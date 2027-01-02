"use client";

import { useRef, useState } from "react";
import { IconImage } from "@/components/icons";
import { Modal } from "@/components/ui";
import { apiFetch } from "@/lib/auth-client";
import { productsApi } from "../api/products-api";
import { PRODUCT_IMAGE_MAX_BYTES, PRODUCT_IMAGE_TYPES } from "../constants";
import type { Product } from "../types";
import css from "./product-record.module.css";

/** The product's photo. Without one, the square is the button that adds it. */
export function ProductPhoto({
  product,
  canChange,
  onChanged,
  onError,
}: {
  product: Pick<Product, "id" | "name" | "imageUrl">;
  canChange: boolean;
  onChanged: () => void;
  onError: (message: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [saving, setSaving] = useState(false);
  const [large, setLarge] = useState(false);

  async function upload(file: File) {
    if (!PRODUCT_IMAGE_TYPES.includes(file.type)) return onError("A photo has to be a JPEG, PNG or WebP file.");
    if (file.size > PRODUCT_IMAGE_MAX_BYTES) return onError("A photo has to be under 2 MB.");
    setSaving(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await apiFetch("/uploads/image?context=products", { method: "POST", body: form });
      const body = (await res.json().catch(() => null)) as { url?: string; message?: string } | null;
      if (!res.ok || !body?.url) throw new Error(body?.message ?? "Couldn't upload the photo");
      await productsApi.update(product.id, { imageUrl: body.url });
      onChanged();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Couldn't upload the photo");
    } finally {
      setSaving(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  const input = canChange ? (
    <input
      ref={inputRef}
      type="file"
      accept={PRODUCT_IMAGE_TYPES.join(",")}
      className={css.srOnly}
      tabIndex={-1}
      aria-label="Product photo"
      onChange={(e) => {
        const file = e.target.files?.[0];
        if (file) void upload(file);
      }}
    />
  ) : null;

  if (!product.imageUrl) {
    return canChange ? (
      <span className={css.photoWrap}>
        {input}
        <button type="button" className={css.photo} disabled={saving} onClick={() => inputRef.current?.click()}>
          <IconImage size={20} aria-hidden />
          {saving ? "Adding…" : "Add photo"}
        </button>
      </span>
    ) : (
      <span className={css.photo} aria-hidden>
        <IconImage size={22} />
      </span>
    );
  }
  return (
    <span className={css.photoWrap}>
      {input}
      <button type="button" className={css.photo} aria-label="See the photo larger" onClick={() => setLarge(true)}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={product.imageUrl} alt={product.name} />
      </button>
      {canChange ? (
        <button type="button" className={css.photoChange} disabled={saving} onClick={() => inputRef.current?.click()}>
          {saving ? "Saving…" : "Change"}
        </button>
      ) : null}
      <Modal open={large} size="md" title={product.name} onClose={() => setLarge(false)}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={product.imageUrl} alt={product.name} className={css.photoLarge} />
      </Modal>
    </span>
  );
}
