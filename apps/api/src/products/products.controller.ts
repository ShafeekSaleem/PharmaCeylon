import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  StreamableFile,
} from "@nestjs/common";
import { isUUID } from "class-validator";
import { AccessService } from "../security/access.service";
import { CounterRoute } from "../security/decorators/counter-route.decorator";
import { CurrentUser } from "../security/decorators/current-user.decorator";
import { RequireBranchId } from "../security/decorators/require-branch.decorator";
import { RequirePermission } from "../security/decorators/require-permission.decorator";
import {
  AuthenticatedRequest,
  RequestUser,
} from "../security/interfaces/authenticated-request.interface";
import {
  BulkProductsDto,
  BulkSelectionDto,
} from "./dto/bulk-products.dto";
import { AddReferenceDto, RangeExitDto, ReferenceAddDto } from "./dto/reference-add.dto";
import { CreateProductDto } from "./dto/create-product.dto";
import { UpdateProductDto } from "./dto/update-product.dto";
import { AddProductBarcodeDto, UpdateProductBarcodeDto } from "./dto/product-barcode.dto";
import { MakeBarcodesDto, QuickEditDto, UnknownBarcodeDto } from "./dto/quick-edit.dto";
import { SetProductPricesDto } from "./dto/product-price.dto";
import { OwnBarcodeService } from "./own-barcode.service";
import { ProductBarcodeService } from "./product-barcode.service";
import { ProductInsightsService } from "./product-insights.service";
import { ProductOrganizeService } from "./product-organize.service";
import { ProductPriceService } from "./product-price.service";
import { isProductView, isQuickEditView, parseCsv } from "./product-query.util";
import { ProductQuickEditService, type QuickEditQuery } from "./product-quick-edit.service";
import { ProductsService } from "./products.service";
import { UnknownBarcodeService } from "./unknown-barcode.service";

@Controller("products")
export class ProductsController {
  constructor(
    private readonly products: ProductsService,
    private readonly organize: ProductOrganizeService,
    private readonly access: AccessService,
    private readonly barcodes: ProductBarcodeService,
    private readonly prices: ProductPriceService,
    private readonly insights: ProductInsightsService,
    private readonly ownBarcodes: OwnBarcodeService,
    private readonly quickEdit: ProductQuickEditService,
    private readonly unknownBarcodes: UnknownBarcodeService,
  ) {}

  @RequirePermission("products.view")
  @Get()
  list(
    @CurrentUser() user: RequestUser,
    @Req() req: AuthenticatedRequest,
    @Query("q") q?: string,
    @Query("skip") skip?: string,
    @Query("take") take?: string,
    @Query("dosageForm") dosageForm?: string,
    @Query("brandName") brandName?: string,
    @Query("schedule") schedule?: string,
    @Query("isControlled") isControlled?: string,
    @Query("requiresPrescription") requiresPrescription?: string,
    @Query("status") status?: string,
    @Query("rangeStatus") rangeStatus?: string,
    @Query("lowStock") lowStock?: string,
    @Query("categoryId") categoryId?: string,
    @Query("commercialCategoryId") commercialCategoryId?: string,
    @Query("tagId") tagId?: string,
    @Query("importId") importId?: string,
    @Query("view") view?: string,
    @Query("sortBy") sortBy?: string,
    @Query("sortDir") sortDir?: string,
  ) {
    return this.products.list(user.tenantId, req.branchId, {
      q,
      skip: skip ? Number(skip) : undefined,
      take: take ? Number(take) : undefined,
      dosageForm,
      brandName,
      schedule,
      isControlled,
      requiresPrescription: requiresPrescription === "true",
      status: status || "all",
      rangeStatus: rangeStatus || "all",
      lowStock: lowStock === "true",
      categoryId,
      commercialCategoryId,
      tagId,
      importId,
      view: isProductView(view) ? view : undefined,
      sortBy,
      sortDir,
    });
  }

  /** Full CSV for all products matching current list filters/sort. Must stay before `:id`. */
  @RequirePermission("products.view")
  @Get("export")
  async exportCsv(
    @CurrentUser() user: RequestUser,
    @Req() req: AuthenticatedRequest,
    @Query("q") q?: string,
    @Query("dosageForm") dosageForm?: string,
    @Query("brandName") brandName?: string,
    @Query("schedule") schedule?: string,
    @Query("isControlled") isControlled?: string,
    @Query("requiresPrescription") requiresPrescription?: string,
    @Query("status") status?: string,
    @Query("rangeStatus") rangeStatus?: string,
    @Query("lowStock") lowStock?: string,
    @Query("categoryId") categoryId?: string,
    @Query("commercialCategoryId") commercialCategoryId?: string,
    @Query("tagId") tagId?: string,
    @Query("importId") importId?: string,
    @Query("view") view?: string,
    @Query("sortBy") sortBy?: string,
    @Query("sortDir") sortDir?: string,
  ): Promise<StreamableFile> {
    const csv = await this.products.exportCsv(user.tenantId, req.branchId, {
      q,
      dosageForm,
      brandName,
      schedule,
      isControlled,
      requiresPrescription: requiresPrescription === "true",
      status: status || "all",
      rangeStatus: rangeStatus || "all",
      lowStock: lowStock === "true",
      categoryId,
      commercialCategoryId,
      tagId,
      importId,
      view: isProductView(view) ? view : undefined,
      sortBy,
      sortDir,
    });
    return new StreamableFile(Buffer.from(csv, "utf-8"), {
      type: "text/csv; charset=utf-8",
      disposition: 'attachment; filename="products-export.csv"',
    });
  }

  /**
   * Catalog-organisation coverage: how much of the range is filed somewhere real. Must stay
   * ahead of the `:id` routes, or the path segment is parsed as a product id.
   */
  @RequirePermission("products.view")
  @Get("organize/coverage")
  coverage(@CurrentUser() user: RequestUser) {
    return this.organize.coverage(user.tenantId);
  }

  /** The worklist itself — ranged products with no real category, each with a suggestion. */
  @RequirePermission("products.view")
  @Get("organize/unplaced")
  unplaced(
    @CurrentUser() user: RequestUser,
    @Query("skip") skip?: string,
    @Query("take") take?: string,
  ) {
    return this.organize.unplaced(
      user.tenantId,
      skip ? Number(skip) : undefined,
      take ? Number(take) : undefined,
    );
  }

  /**
   * What the selected products already carry — the tags on them and the categories they are
   * filed under. Lets the bulk dialog mark an option as "already on all of these" instead of
   * offering it and reporting "0 updated" afterwards.
   */
  @RequirePermission("products.manage")
  @Post("bulk/selection")
  bulkSelection(
    @CurrentUser() user: RequestUser,
    @Body() dto: BulkSelectionDto,
  ) {
    return this.products.bulkSelectionFacets(user.tenantId, dto);
  }

  /**
   * What a bulk action would do, so the confirmation dialog can state the change before it
   * happens rather than reporting it afterwards. Same body as `POST bulk`, no writes.
   */
  @RequirePermission("products.manage")
  @Post("bulk/preview")
  bulkPreview(@CurrentUser() user: RequestUser, @Body() dto: BulkProductsDto) {
    return this.products.bulkPreview(user.tenantId, dto);
  }

  /**
   * Range/un-range, activate/deactivate, or re-file the categories and tags of many products
   * in one call. Declared before the `:id` routes so the path segment is never parsed as a
   * product id.
   */
  @RequirePermission("products.manage")
  @Post("bulk")
  bulk(@CurrentUser() user: RequestUser, @Body() dto: BulkProductsDto) {
    return this.products.bulkUpdate(user.tenantId, user.userId, dto);
  }

  /**
   * The Reference Catalog's Add action, dry-run. Reports duplicates and compliance differences
   * so the confirmation can state them, and so `reference/add` can refuse anything the operator
   * has not acknowledged.
   */
  @RequirePermission("products.view")
  @Post("reference/preview-add")
  previewReferenceAdd(
    @CurrentUser() user: RequestUser,
    @Body() dto: ReferenceAddDto,
  ) {
    return this.products.previewReferenceAdd(
      user.tenantId,
      dto.referenceProductIds,
    );
  }

  /** One register medicine, with the barcode, price and pack typed while adding it. */
  @RequirePermission("products.manage")
  @Post("reference/:id/add")
  async addOneReference(
    @CurrentUser() user: RequestUser,
    @Req() req: AuthenticatedRequest,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: AddReferenceDto,
  ) {
    if (dto.sellingPrice !== undefined || dto.maxRetailPrice !== undefined) await this.mayPrice(user, req.branchId);
    return this.products.addReference(user.tenantId, user.userId, id, dto);
  }

  @RequirePermission("products.manage")
  @Post("reference/add")
  addReference(@CurrentUser() user: RequestUser, @Body() dto: ReferenceAddDto) {
    return this.products.addReferenceProducts(
      user.tenantId,
      user.userId,
      dto.referenceProductIds,
      { acknowledgeWarnings: dto.acknowledgeWarnings },
    );
  }

  /**
   * Take products out of the range. Not a rename of "unrange": the policy decides per product
   * whether that means going back to the register (only ever for register-derived rows with no
   * history), being deactivated, or being refused because stock is still on hand.
   */
  @RequirePermission("products.manage")
  @Post("range/exit")
  rangeExit(@CurrentUser() user: RequestUser, @Body() dto: RangeExitDto) {
    return this.products.applyRangeExit(user.tenantId, dto.productIds);
  }

  /** What the list's header and quick views count, for the whole range at this branch. */
  @RequirePermission("products.view")
  @Get("summary")
  summary(@CurrentUser() user: RequestUser, @Req() req: AuthenticatedRequest) {
    return this.insights.summary(user.tenantId, req.branchId);
  }

  /** Where a product with this name is likely to be filed. */
  @RequirePermission("products.view")
  @Get("category-guess")
  categoryGuess(
    @CurrentUser() user: RequestUser,
    @Query("name") name?: string,
    @Query("genericName") genericName?: string,
  ) {
    return this.insights.guessCategory(user.tenantId, name ?? "", genericName);
  }

  /** What a scanned code stands for: the product and how many units. Before the `:id` routes. */
  @RequirePermission("products.view")
  @Get("barcodes/lookup")
  barcodeLookup(@CurrentUser() user: RequestUser, @Query("code") code?: string) {
    return this.barcodes.lookup(user.tenantId, code ?? "");
  }

  /** Products still showing a code another product owns. */
  @RequirePermission("products.view")
  @Get("barcodes/clashes")
  barcodeClashes(@CurrentUser() user: RequestUser) {
    return this.barcodes.clashes(user.tenantId);
  }

  /** Products without a code, most in stock first: what Scan barcodes walks through. */
  @RequirePermission("products.view")
  @Get("barcodes/queue")
  barcodeQueue(@CurrentUser() user: RequestUser, @Req() req: AuthenticatedRequest, @Query("take") take?: string) {
    const wanted = Math.trunc(Number(take));
    return this.ownBarcodes.queue(user.tenantId, req.branchId, wanted >= 1 ? Math.min(wanted, 500) : 50);
  }

  /** Makes a code for each product that has none. A product that has one is answered with it. */
  @RequirePermission("products.manage")
  @Post("barcodes/own")
  makeBarcodes(@CurrentUser() user: RequestUser, @Body() dto: MakeBarcodesDto) {
    return this.ownBarcodes.make(user.tenantId, user.userId, dto.productIds);
  }

  /** What to print on labels for these products. */
  @RequirePermission("products.view")
  @Get("labels")
  labels(@CurrentUser() user: RequestUser, @Req() req: AuthenticatedRequest, @Query("ids") ids?: string) {
    const wanted = parseCsv(ids);
    if (wanted.length === 0 || wanted.length > 100 || !wanted.every((id) => isUUID(id))) {
      throw new BadRequestException("Choose between 1 and 100 products");
    }
    return this.ownBarcodes.labels(user.tenantId, req.branchId, wanted);
  }

  /** Codes counters scanned that no product has. */
  @RequirePermission("products.view")
  @Get("barcodes/unknown")
  listUnknownBarcodes(@CurrentUser() user: RequestUser) {
    return this.unknownBarcodes.list(user.tenantId);
  }

  /** A counter scanned a code it doesn't know. */
  @RequirePermission("sales.pos_use")
  @CounterRoute()
  @Post("barcodes/unknown")
  reportUnknownBarcode(
    @CurrentUser() user: RequestUser, @RequireBranchId() branchId: string, @Body() dto: UnknownBarcodeDto,
  ) {
    return this.unknownBarcodes.report(user.tenantId, branchId, user.userId, dto.code);
  }

  @RequirePermission("products.manage")
  @Post("barcodes/unknown/:id/ignore")
  ignoreUnknownBarcode(@CurrentUser() user: RequestUser, @Param("id", ParseUUIDPipe) id: string) {
    return this.unknownBarcodes.ignore(user.tenantId, user.userId, id);
  }

  @RequirePermission("products.manage", "products.price")
  @Get("quick-edit")
  async quickEditList(
    @CurrentUser() user: RequestUser, @Req() req: AuthenticatedRequest, @Query() query: Record<string, string>,
  ) {
    const access = await this.access.resolve(user, req.branchId);
    return this.quickEdit.list(user.tenantId, req.branchId, {
      ...quickEditQuery(query, access.has("costs.view")),
      skip: query.skip ? Number(query.skip) : undefined,
      take: query.take ? Number(query.take) : undefined,
    }, { canViewCost: access.has("costs.view") });
  }

  @RequirePermission("products.manage", "products.price")
  @Get("quick-edit/counts")
  async quickEditCounts(@CurrentUser() user: RequestUser, @Req() req: AuthenticatedRequest) {
    const access = await this.access.resolve(user, req.branchId);
    return this.quickEdit.counts(user.tenantId, req.branchId, { canViewCost: access.has("costs.view") });
  }

  /** Every price the same filters select, to work out a percentage change before saving it. */
  @RequirePermission("products.price")
  @Get("quick-edit/prices")
  async quickEditPrices(
    @CurrentUser() user: RequestUser, @Req() req: AuthenticatedRequest, @Query() query: Record<string, string>,
  ) {
    const access = await this.access.resolve(user, req.branchId);
    return this.quickEdit.prices(user.tenantId, req.branchId, quickEditQuery(query, access.has("costs.view")));
  }

  /** Saves each row on its own and says which ones were refused, and why. */
  @RequirePermission("products.manage", "products.price")
  @Post("quick-edit")
  async saveQuickEdit(
    @CurrentUser() user: RequestUser, @Req() req: AuthenticatedRequest, @Body() dto: QuickEditDto,
  ) {
    const access = await this.access.resolve(user, req.branchId);
    if (dto.rows.some((row) => row.sellingPrice !== undefined)) await this.mayPrice(user, req.branchId);
    if (dto.rows.some((row) => row.reorderLevel !== undefined || row.barcode !== undefined) && !access.has("products.manage")) {
      throw new ForbiddenException("Changing reorder levels and barcodes needs permission to manage products.");
    }
    return this.quickEdit.save(user.tenantId, user.userId, dto);
  }

  @RequirePermission("products.manage")
  @Post(":id/barcodes")
  addBarcode(
    @CurrentUser() user: RequestUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: AddProductBarcodeDto,
  ) {
    return this.barcodes.add(user.tenantId, user.userId, id, dto);
  }

  @RequirePermission("products.manage")
  @Patch(":id/barcodes/:barcodeId")
  updateBarcode(
    @CurrentUser() user: RequestUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("barcodeId", ParseUUIDPipe) barcodeId: string,
    @Body() dto: UpdateProductBarcodeDto,
  ) {
    return this.barcodes.update(user.tenantId, user.userId, id, barcodeId, dto);
  }

  @RequirePermission("products.manage")
  @Delete(":id/barcodes/:barcodeId")
  removeBarcode(
    @CurrentUser() user: RequestUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("barcodeId", ParseUUIDPipe) barcodeId: string,
  ) {
    return this.barcodes.remove(user.tenantId, user.userId, id, barcodeId);
  }

  @RequirePermission("products.view")
  @Get(":id/prices")
  async getPrices(
    @CurrentUser() user: RequestUser,
    @Req() req: AuthenticatedRequest,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    const access = await this.access.resolve(user, req.branchId);
    return this.withBranchRights(user, req.branchId, await this.prices.get(user.tenantId, id, { canViewCost: access.has("costs.view") }));
  }

  @RequirePermission("products.view")
  @Get(":id/prices/history")
  priceHistory(@CurrentUser() user: RequestUser, @Param("id", ParseUUIDPipe) id: string) {
    return this.prices.history(user.tenantId, id);
  }

  /** The price for every branch, branches' own prices and the NMRA maximum. */
  @RequirePermission("products.price")
  @Patch(":id/prices")
  async setPrices(
    @CurrentUser() user: RequestUser,
    @Req() req: AuthenticatedRequest,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: SetProductPricesDto,
  ) {
    const access = await this.access.resolve(user, req.branchId);
    await this.mayPriceBranches(user, req.branchId, dto);
    return this.withBranchRights(user, req.branchId, await this.prices.set(user.tenantId, user.userId, id, dto, { canViewCost: access.has("costs.view") }));
  }

  @RequirePermission("products.view")
  @Get(":id/detail")
  async detail(
    @CurrentUser() user: RequestUser,
    @Req() req: AuthenticatedRequest,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    const access = await this.access.resolve(user, req.branchId);
    const [detail, insights] = await Promise.all([
      this.products.getDetail(user.tenantId, req.branchId, id, { canViewCost: access.has("costs.view") }),
      this.insights.product(user.tenantId, req.branchId, id, {
        canViewSales: access.has("sales.view"), canViewSuppliers: access.has("suppliers.view"),
        canViewPurchasing: access.has("purchasing.view"),
      }),
    ]);
    return { ...detail, insights };
  }

  @RequirePermission("products.view")
  @Get(":id")
  getOne(
    @CurrentUser() user: RequestUser,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.products.getById(user.tenantId, id);
  }

  @RequirePermission("products.manage")
  @Post()
  async create(
    @CurrentUser() user: RequestUser,
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateProductDto,
  ) {
    if (dto.sellingPrice !== undefined || dto.maxRetailPrice !== undefined) {
      await this.mayPrice(user, req.branchId);
    }
    return this.products.create(user.tenantId, user.userId, dto);
  }

  @RequirePermission("products.manage")
  @Patch(":id")
  async update(
    @CurrentUser() user: RequestUser,
    @Req() req: AuthenticatedRequest,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: UpdateProductDto,
  ) {
    if (dto.prices) {
      await this.mayPrice(user, req.branchId);
      await this.mayPriceBranches(user, req.branchId, dto.prices);
    }
    return this.products.update(user.tenantId, user.userId, id, dto);
  }

  @RequirePermission("products.delete")
  @Delete(":id")
  remove(
    @CurrentUser() user: RequestUser,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.products.remove(user.tenantId, user.userId, id);
  }

  private async mayPrice(user: RequestUser, branchId: string | undefined) {
    const access = await this.access.resolve(user, branchId);
    if (!access.has("products.price")) {
      throw new ForbiddenException("Setting a price needs the \"Change prices\" permission.");
    }
  }

  /** Says at which branches this person may change the price, so the form only offers those. */
  private async withBranchRights<T extends { branches: Array<{ branchId: string }> }>(
    user: RequestUser, current: string | undefined, prices: T,
  ) {
    const here = (await this.access.resolve(user, current)).has("products.price");
    const branches = await Promise.all(prices.branches.map(async (branch) => ({
      ...branch,
      canPrice: here && (branch.branchId === current || (await this.access.resolve(user, branch.branchId)).has("products.price")),
    })));
    return { ...prices, branches };
  }

  /** A branch's own price needs the permission at that branch, not only at the one selected. */
  private async mayPriceBranches(user: RequestUser, current: string | undefined, dto: SetProductPricesDto) {
    for (const branchId of new Set((dto.branchPrices ?? []).map((row) => row.branchId))) {
      if (branchId !== current && !(await this.access.resolve(user, branchId)).has("products.price")) {
        throw new ForbiddenException("You can't change prices at one of those branches.");
      }
    }
  }
}

/** The list's own filters, and Quick edit's two extra views. */
function quickEditQuery(query: Record<string, string>, canViewCost: boolean): QuickEditQuery {
  const { view } = query;
  return {
    q: query.q,
    dosageForm: query.dosageForm,
    brandName: query.brandName,
    schedule: query.schedule,
    isControlled: query.isControlled,
    requiresPrescription: query.requiresPrescription === "true",
    status: query.status || "all",
    lowStock: query.lowStock === "true",
    categoryId: query.categoryId,
    commercialCategoryId: query.commercialCategoryId,
    tagId: query.tagId,
    view: isProductView(view) || (isQuickEditView(view) && (canViewCost || view !== "low_margin")) ? view : undefined,
    sortBy: query.sortBy,
    sortDir: query.sortDir,
  };
}
