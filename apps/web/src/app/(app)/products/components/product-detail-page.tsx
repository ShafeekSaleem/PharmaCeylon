"use client";

import { Fragment, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { formatDisplayDate } from "@pharmaceylon/shared";
import { Alert } from "@/components/alert";
import { IconBox, IconClock, IconEdit, IconLayers, IconPrinter, IconTag } from "@/components/icons";
import { ActionButton, RowMenu, type RowMenuAction } from "@/components/ui";
import { usePageChrome } from "@/lib/page-chrome-context";
import { usePermissions } from "@/lib/permissions";
import { MetricStrip } from "../../customers/components/metric-strip";
import { RecordTabs, type RecordTab } from "../../customers/components/record-tabs";
import pageCss from "../../customers/[id]/profile.module.css";
import { productsApi } from "../api/products-api";
import { CATALOG_SOURCE_LABELS } from "../constants";
import { useProductDelete } from "../hooks/use-product-delete";
import { useProductDetailUrl } from "../hooks/use-product-detail-url";
import { useProductRecord } from "../hooks/use-product-record";
import type { ProductDetail, ProductDetailTab } from "../types";
import { boughtIn, genericAndMaker, isMedicineRow } from "../utils/product-words";
import { AddProductSheet } from "./add-product-sheet";
import { PrintLabelsDialog } from "./print-labels-dialog";
import { ProductBranchNotice } from "./product-branch-notice";
import {
  BarcodesCard,
  BranchStockCard,
  PriceCard,
  SaleClassPill,
  daysLeftMetric,
  productMetrics,
} from "./product-cards";
import { ProductDeleteDialog } from "./product-delete-dialog";
import { ProductDetailSkeleton } from "./product-detail-skeleton";
import { ProductNmraLinkCard } from "./product-nmra-link-card";
import { ProductPhoto } from "./product-photo";
import { ProductReferenceNotice } from "./product-reference-notice";
import { ProductSheet } from "./product-sheet";
import { ActivityCard, BatchesCard, MovementsCard } from "./product-tabs";
import css from "./product-record.module.css";

const PANEL_ID = "product-record";

/**
 * A product's own page, laid out as a customer's: who it is and its figures, four tabs, and the
 * details that stay true whichever tab is open. Editing uses the same panel as the list.
 */
export function ProductDetailPage({ productId }: { productId: string }) {
  const router = useRouter();
  const { permissionKeys } = usePermissions();
  const can = (key: string) => permissionKeys.includes(key);
  const canManage = can("products.manage");
  const canPrice = can("products.price");
  const { setLastSegmentLabel } = usePageChrome();
  const { tab, setTab, returnTo } = useProductDetailUrl(productId);
  const { detail, prices, changes, error, reload, branchId } = useProductRecord(productId);
  const remove = useProductDelete(() => router.push(returnTo));
  const [editing, setEditing] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [adding, setAdding] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const product = detail?.product;
  useEffect(() => {
    if (product?.name) setLastSegmentLabel(product.name);
    return () => setLastSegmentLabel(null);
  }, [product?.name, setLastSegmentLabel]);

  const back = (
    <Link href={returnTo} className={pageCss.back}>
      ← Back to products
    </Link>
  );

  if (!detail || !product) {
    if (!error) return <ProductDetailSkeleton />;
    return (
      <div className={pageCss.page}>
        {back}
        <Alert variant="error">{error}</Alert>
      </div>
    );
  }

  const ranged = product.rangeStatus === "RANGED";
  const edit = canManage || canPrice ? () => setEditing(true) : null;
  const q = `productId=${product.id}`;

  async function setSelling(isActive: boolean) {
    setActionError(null);
    try {
      await productsApi.update(productId, { isActive });
      setNotice(
        isActive
          ? `${product!.name} is selling again.`
          : `${product!.name} isn't selling any more. Counters won't offer it; its stock and history stay.`,
      );
      await reload();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Couldn't change that");
    }
  }

  const menu: RowMenuAction[] = [
    ...(ranged && can("inventory.manage") ? [{ label: "Adjust stock", onClick: () => router.push(`/inventory?${q}&openAdjustment=1`) }] : []),
    ...(ranged && can("purchasing.manage") ? [{ label: "Order more", onClick: () => router.push(`/purchasing?${q}&action=create-po`) }] : []),
    ...(can("audit.view")
      ? [
          {
            label: "Open in the audit log",
            onClick: () =>
              router.push(`/audit?entityName=product&entityId=${product.id}&entityLabel=${encodeURIComponent(product.name)}`),
          },
        ]
      : []),
    ...(ranged && canManage
      ? [
          {
            label: product.isActive ? "Stop selling" : "Sell it again",
            separated: true,
            hint: product.isActive ? "Counters won't offer it. You can undo this." : undefined,
            onClick: () => void setSelling(!product.isActive),
          },
        ]
      : []),
    ...(ranged && can("products.delete") ? [{ label: "Delete", danger: true, onClick: () => remove.ask(product) }] : []),
  ];

  const held = detail.batches.filter((b) => b.qtyOnHand > 0).length;
  const tabs: RecordTab<ProductDetailTab>[] = [
    { id: "overview", label: "Overview", icon: <IconBox size={15} /> },
    { id: "stock", label: "Batches and stock", count: held, icon: <IconLayers size={15} /> },
    { id: "pricing", label: "Prices", icon: <IconTag size={15} /> },
    { id: "history", label: "Activity", icon: <IconClock size={15} /> },
  ];
  const orderHref = can("purchasing.manage") ? `/purchasing?${q}&action=create-po` : null;
  const priceCard = prices ? <PriceCard prices={prices} onChange={canPrice ? edit : null} /> : null;
  const stockCard = <BranchStockCard detail={detail} branchId={branchId} orderHref={orderHref} />;

  return (
    <div className={pageCss.page}>
      {back}
      {ranged ? <ProductBranchNotice /> : <ProductReferenceNotice name={product.name} onAdd={canManage ? () => setAdding(true) : null} />}
      {error ? <Alert variant="error">{error}</Alert> : null}
      {actionError ? (
        <Alert variant="error" onClose={() => setActionError(null)}>
          {actionError}
        </Alert>
      ) : null}
      {notice ? (
        <Alert variant="success" onClose={() => setNotice(null)}>
          {notice}
        </Alert>
      ) : null}

      <div className={pageCss.shell}>
        <div className={pageCss.main}>
          <header className={pageCss.hero}>
            <div className={pageCss.heroTop}>
              <ProductPhoto
                product={product}
                canChange={ranged && canManage && can("uploads.image")}
                onChanged={() => void reload()}
                onError={setActionError}
              />
              <div className={pageCss.who}>
                <h1 className={pageCss.name}>{product.name}</h1>
                <p className={pageCss.contactLine}>
                  {[...genericAndMaker(product), product.barcode].filter(Boolean).join(" · ")}
                </p>
                <div className={pageCss.badges}>
                  {ranged ? (
                    <span className={`${css.pill} ${product.isActive ? css.pillOk : css.pillWarn}`}>
                      {product.isActive ? "Selling" : "Not selling"}
                    </span>
                  ) : null}
                  {isMedicineRow(product) ? <SaleClassPill product={product} /> : null}
                  {(product.categories ?? []).map((c) => (
                    <span key={c.id} className={`${css.pill} ${css.pillGrey}`}>
                      {c.name}
                    </span>
                  ))}
                </div>
              </div>
              <div className={pageCss.headActions}>
                {ranged ? (
                  <ActionButton variant="secondary" icon={<IconPrinter size={15} />} onClick={() => setPrinting(true)}>
                    Print labels
                  </ActionButton>
                ) : null}
                {ranged && edit ? (
                  <ActionButton icon={<IconEdit size={15} />} onClick={edit}>
                    Edit
                  </ActionButton>
                ) : null}
                {menu.length > 0 ? (
                  <span className={pageCss.more}>
                    <RowMenu label={product.name} actions={menu} />
                  </span>
                ) : null}
              </div>
            </div>
            {ranged ? (
              <MetricStrip metrics={[...productMetrics(detail, prices, branchId), daysLeftMetric(detail, branchId)]} />
            ) : null}
          </header>

          {ranged ? (
            <>
              <RecordTabs label="Product" tabs={tabs} active={tab} panelId={PANEL_ID} onChange={setTab} />
              <div id={PANEL_ID} role="tabpanel" aria-labelledby={`${PANEL_ID}-${tab}`} className={pageCss.tabBody}>
                {tab === "overview" ? (
                  <>
                    {priceCard}
                    <BarcodesCard product={product} canEdit={canManage} onChanged={() => void reload()} />
                    <BatchesCard
                      detail={detail}
                      action={
                        <button type="button" className={css.headButton} onClick={() => setTab("stock")}>
                          See every branch
                        </button>
                      }
                    />
                    {stockCard}
                  </>
                ) : null}
                {tab === "stock" ? (
                  <>
                    {stockCard}
                    <BatchesCard detail={detail} />
                    <MovementsCard detail={detail} ledgerHref={can("inventory.view") ? `/inventory/movements?${q}` : null} />
                  </>
                ) : null}
                {tab === "pricing" ? (
                  <>
                    {priceCard}
                    <ActivityCard detail={detail} changes={changes} only="price" />
                  </>
                ) : null}
                {tab === "history" ? <ActivityCard detail={detail} changes={changes} /> : null}
              </div>
            </>
          ) : null}
        </div>

        <aside className={pageCss.aside} aria-label="Product details">
          <DetailsCard detail={detail} onEdit={ranged && canManage ? edit : null} canOpenSupplier={can("suppliers.view")} />
          <ProductNmraLinkCard product={product} canWrite={canManage} onChanged={() => void reload()} />
        </aside>
      </div>

      {editing ? (
        <ProductSheet
          row={product}
          startEditing
          editOnly
          canManage={canManage}
          canPrice={canPrice}
          orderHref={orderHref}
          pageHref={`/products/${product.id}`}
          onClose={() => setEditing(false)}
          onChanged={(message) => {
            if (message) setNotice(message);
            void reload();
          }}
        />
      ) : null}
      {adding ? (
        <AddProductSheet
          reference={product}
          may={{
            canPrice,
            canStock: can("inventory.manage"),
            canDraftStock: can("products.import") && can("costs.view"),
            canImport: can("products.import"),
            canUpload: can("uploads.image"),
          }}
          onClose={() => setAdding(false)}
          onAdded={(added) => {
            setNotice(`${added.name} is one of your products now.`);
            void reload();
          }}
          onOpen={(other) => router.push(`/products/${other.id}`)}
          onSeeRegister={(text) => router.push(`/products?${new URLSearchParams({ scope: "reference", q: text })}`)}
        />
      ) : null}
      {printing ? (
        <PrintLabelsDialog
          productIds={[product.id]}
          canMake={canManage}
          onClose={() => setPrinting(false)}
          onMade={() => void reload()}
        />
      ) : null}
      <ProductDeleteDialog remove={remove} />
    </div>
  );
}

/** Everything that rarely changes. Only what is known is listed, so nothing reads as a row of dashes. */
function DetailsCard({
  detail,
  onEdit,
  canOpenSupplier,
}: {
  detail: ProductDetail;
  onEdit: (() => void) | null;
  canOpenSupplier: boolean;
}) {
  const { product, insights } = detail;
  const [every, setEvery] = useState(false);
  const supplier = insights?.usualSupplier;
  const registration = product.registrationNo
    ? `${product.registrationNo}${product.nmraRegistrationValid === false ? ", not current" : product.nmraRegistrationValid ? ", valid" : ""}`
    : null;
  const names = (product.aliases ?? []).filter((a) => !CODE_NAMES.has(a.aliasType)).map((a) => a.aliasText);
  const facts: Array<[string, ReactNode]> = [
    ["Maker", product.manufacturer],
    ["Strength and form", [product.strength, product.dosageForm?.toLocaleLowerCase()].filter(Boolean).join(" · ")],
    ["Registration", registration],
    ...(product.rangeStatus === "RANGED"
      ? ([
          ["Buying pack", boughtIn(product)],
          [
            "Usual supplier",
            supplier && canOpenSupplier ? (
              <Link href={`/suppliers?supplier=${supplier.id}`} className={css.headLink}>
                {supplier.name}
              </Link>
            ) : (
              supplier?.name
            ),
          ],
        ] as Array<[string, ReactNode]>)
      : []),
    ["Storage", product.storage],
    ["Code (SKU)", product.sku],
    ["Other names", names.join(", ")],
  ];
  const rest: Array<[string, ReactNode]> = [
    ["Brand", same(product.brandName, product.name) ? null : product.brandName],
    ["Registered on", product.registrationDate ? formatDisplayDate(product.registrationDate) : null],
    ["Registration type", product.regType],
    ["Dossier", product.dossierNo],
    ["Made in", product.countryOfOrigin],
    ["Local agent", product.localAgent],
    ["Pack on the register", [product.packSize, product.packType].filter(Boolean).join(" · ")],
    ["Shelf life", product.shelfLife],
    ["Tax", product.taxCategory],
    ["Tags", (product.tags ?? []).map((t) => t.name).join(", ")],
    ["Added", `${formatDisplayDate(product.createdAt)} · ${CATALOG_SOURCE_LABELS[product.source] ?? product.source}`],
  ];
  // A register medicine has no tabs beside this card, so everything known about it is shown.
  const shown = every || product.rangeStatus !== "RANGED" ? [...facts, ...rest] : facts;
  return (
    <section className={pageCss.card}>
      <div className={pageCss.cardHead}>
        <h2 className={css.cardTitle}>Details</h2>
        {onEdit ? (
          <button type="button" className={css.headButton} onClick={onEdit}>
            Edit
          </button>
        ) : null}
      </div>
      <dl className={pageCss.facts}>
        {shown
          .filter(([, value]) => Boolean(value))
          .map(([label, value]) => (
            <Fragment key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </Fragment>
          ))}
      </dl>
      {product.rangeStatus === "RANGED" ? (
        <button
          type="button"
          className={`${css.headButton} ${css.allFacts}`}
          aria-expanded={every}
          onClick={() => setEvery((v) => !v)}
        >
          {every ? "Show less" : "Show everything"}
        </button>
      ) : null}
    </section>
  );
}

/** Codes the import files as names so that search finds them; they aren't what anyone calls it. */
const CODE_NAMES = new Set(["barcode", "registration_no", "dossier_no"]);

function same(a: string | null, b: string): boolean {
  return a?.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();
}

