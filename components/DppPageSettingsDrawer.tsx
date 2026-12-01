"use client";

import { useEffect, useState, type ChangeEvent } from "react";
import { ExternalLink, ImagePlus, Loader2, RefreshCw, Trash2, X } from "lucide-react";
import ConfirmDialog from "@/components/ConfirmDialog";
import DppQrCode from "@/components/DppQrCode";
import { useDialogA11y } from "@/components/useDialogA11y";
import { parseCompositionNotes } from "@/data/compositionNotes";
import {
  DPP_CERTIFICATIONS,
  DPP_CERTIFICATION_IDS,
  parseVisibleCertifications,
} from "@/data/certifications";
import type { DppPage, DppPageStatus } from "@/types/dppPage";
import type { TraceabilityFibre, TraceabilityGate, TraceabilityRecord } from "@/types/traceability";
import { evaluateTraceabilityGate, traceabilityGateMessage } from "@/types/traceability";

const fieldClass =
  "h-11 w-full rounded-lg border border-[#d8dfcf] bg-white px-3 text-base font-medium outline-none transition focus:border-forest focus:ring-4 focus:ring-[#174f3a]/10 sm:h-10 sm:text-sm";
const MAX_PHOTO_DATA_LENGTH = 1_500_000;

async function compressPhoto(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const maxDimension = 1400;
  const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d");

  if (!context) {
    bitmap.close();
    throw new Error("This browser cannot compress the photo.");
  }

  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();

  let dataUrl = canvas.toDataURL("image/jpeg", 0.82);

  if (dataUrl.length > MAX_PHOTO_DATA_LENGTH) {
    dataUrl = canvas.toDataURL("image/jpeg", 0.65);
  }

  if (dataUrl.length > MAX_PHOTO_DATA_LENGTH) {
    throw new Error("The photo is still too large after compression. Choose another photo.");
  }

  return dataUrl;
}

interface DppPageSettingsDrawerProps {
  milRef: string;
  defaultTitle: string;
  mappedNodeCount: number;
  onNotify: (message: string) => void;
  onClose: () => void;
}

export default function DppPageSettingsDrawer({
  milRef,
  defaultTitle,
  mappedNodeCount,
  onNotify,
  onClose,
}: DppPageSettingsDrawerProps) {
  const [loading, setLoading] = useState(true);
  const [title, setTitle] = useState(defaultTitle);
  const [intro, setIntro] = useState("");
  const [styleName, setStyleName] = useState("");
  const [photoData, setPhotoData] = useState<string | null>(null);
  const [photoLoading, setPhotoLoading] = useState(false);
  const [cadPhotoLoading, setCadPhotoLoading] = useState(false);
  const [photoSource, setPhotoSource] = useState<"db" | "ftp" | "">("");
  const [fibres, setFibres] = useState<TraceabilityFibre[]>([]);
  const [compositionNotes, setCompositionNotes] = useState<Record<string, string>>({});
  const [visibleCertifications, setVisibleCertifications] = useState<string[]>(DPP_CERTIFICATION_IDS);
  const [status, setStatus] = useState<DppPageStatus>("draft");
  const [customPassportId, setCustomPassportId] = useState("");
  const [customPoNumber, setCustomPoNumber] = useState("");
  const [customFabricRef, setCustomFabricRef] = useState("");
  const [customMaterialId, setCustomMaterialId] = useState("");
  const [customFiberComposition, setCustomFiberComposition] = useState("");
  const [customTraceabilityScope, setCustomTraceabilityScope] = useState("");
  const [traceabilityAvailable, setTraceabilityAvailable] = useState(false);
  const [traceabilityGate, setTraceabilityGate] = useState<TraceabilityGate>({
    submitted: false,
    documentsComplete: false,
    missingDocumentCount: 0,
    allowed: false,
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedPage, setSavedPage] = useState<DppPage | null>(null);
  const [dirty, setDirty] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);

  const canPublish = traceabilityAvailable && mappedNodeCount > 0 && traceabilityGate.allowed;
  const publishBlocked = status === "published" && !canPublish;
  const compositionTotal = fibres.reduce((sum, fibre) => sum + (fibre.percentage ?? 0), 0);

  useEffect(() => {
    let active = true;

    async function load() {
      setLoading(true);
      setError(null);

      try {
        const [response, traceabilityResponse] = await Promise.all([
          fetch(`/api/dpp/pages?milRef=${encodeURIComponent(milRef)}`),
          fetch(`/api/dpp/traceability/${encodeURIComponent(milRef)}`).catch(() => null),
        ]);

        const payload = (await response.json()) as { page?: DppPage | null; error?: string };

        if (!response.ok) {
          throw new Error(payload.error ?? "Failed to load the DPP page.");
        }

        let record: TraceabilityRecord | null = null;

        if (traceabilityResponse?.ok) {
          try {
            record = (await traceabilityResponse.json()) as TraceabilityRecord;
          } catch {
            record = null;
          }
        }

        if (!active) {
          return;
        }

        setTraceabilityAvailable(Boolean(record));
        setFibres(record?.fibres ?? []);
        const gate = evaluateTraceabilityGate(record);
        setTraceabilityGate(gate);

        const initialPhoto = payload.page?.photoData ?? null;

        if (payload.page) {
          setTitle(payload.page.title || defaultTitle);
          setIntro(payload.page.intro);
          setStyleName(payload.page.styleName ?? "");
          setPhotoData(initialPhoto);
          setCompositionNotes(parseCompositionNotes(payload.page.compositionNotes));
          setVisibleCertifications(
            parseVisibleCertifications(payload.page.visibleCertifications) ?? DPP_CERTIFICATION_IDS,
          );
          setStatus(payload.page.status === "published" && !gate.allowed ? "draft" : payload.page.status);
          if (payload.page.customFields) {
            try {
              const cf = typeof payload.page.customFields === "string" 
                ? JSON.parse(payload.page.customFields) 
                : payload.page.customFields;
              setCustomPassportId(cf.passportId ?? "");
              setCustomPoNumber(cf.poNumber ?? "");
              setCustomFabricRef(cf.fabricRef ?? "");
              setCustomMaterialId(cf.materialId ?? "");
              setCustomFiberComposition(cf.fiberComposition ?? "");
              setCustomTraceabilityScope(cf.traceabilityScope ?? "");
            } catch {
              // ignore json parse error
            }
          }
          setSavedPage(payload.page);
        } else {
          setTitle(defaultTitle);
          setIntro("");
          setStyleName("");
          setPhotoData(initialPhoto);
          setCompositionNotes({});
          setVisibleCertifications(DPP_CERTIFICATION_IDS);
          setStatus("draft");
          setCustomPassportId("");
          setCustomPoNumber("");
          setCustomFabricRef("");
          setCustomMaterialId("");
          setCustomFiberComposition("");
          setCustomTraceabilityScope("");
        }
        setDirty(false);
      } catch (loadError) {
        if (active) {
          setError(loadError instanceof Error ? loadError.message : "Failed to load the DPP page.");
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    void load();

    return () => {
      active = false;
    };
  }, [milRef, defaultTitle]);

  async function save() {
    setSaving(true);
    setError(null);

    try {
      const response = await fetch("/api/dpp/pages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          milRef,
          title,
          intro,
          styleName,
          status,
          photoData,
          compositionNotes,
          visibleCertifications,
          customFields: {
            passportId: customPassportId.trim() || undefined,
            poNumber: customPoNumber.trim() || undefined,
            fabricRef: customFabricRef.trim() || undefined,
            materialId: customMaterialId.trim() || undefined,
            fiberComposition: customFiberComposition.trim() || undefined,
            traceabilityScope: customTraceabilityScope.trim() || undefined,
          },
        }),
      });

      const payload = (await response.json()) as { page?: DppPage; error?: string };

      if (!response.ok || !payload.page) {
        throw new Error(payload.error ?? "Failed to save the DPP page.");
      }

      setSavedPage(payload.page);
      setDirty(false);
      onNotify(`Page settings saved (${payload.page.status}).`);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Failed to save the DPP page.");
    } finally {
      setSaving(false);
    }
  }

  function toggleCertification(id: string) {
    setVisibleCertifications((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
    setDirty(true);
  }

  async function handlePhotoChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";

    if (!file) {
      return;
    }

    if (!file.type.startsWith("image/")) {
      setError("Choose an image file (JPG, PNG, or WebP).");
      return;
    }

    setPhotoLoading(true);
    setError(null);

    try {
      setPhotoData(await compressPhoto(file));
      setDirty(true);
    } catch (photoError) {
      setError(photoError instanceof Error ? photoError.message : "Failed to process the photo.");
    } finally {
      setPhotoLoading(false);
    }
  }

  async function handleFetchCadPhoto() {
    if (!photoSource) {
      setError("Choose a data source first (CAD database or FTP).");
      return;
    }

    setCadPhotoLoading(true);
    setError(null);

    try {
      const response = await fetch(
        `/api/dpp/cad-photo/${encodeURIComponent(milRef)}?source=${photoSource}`,
      );
      const result = (await response.json()) as { found?: boolean; photoData?: string; error?: string };

      if (!response.ok) {
        throw new Error(result.error ?? "Failed to fetch product photo.");
      }

      if (result.found && result.photoData) {
        setPhotoData(result.photoData);
        setDirty(true);
        onNotify(
          photoSource === "ftp"
            ? "Fabric appearance photo fetched from FTP."
            : "Fabric appearance photo fetched from CAD database.",
        );
      } else {
        onNotify(
          photoSource === "ftp"
            ? "No photo found on FTP for this MilRef."
            : "No CAD fabric appearance photo found for this MilRef.",
        );
      }
    } catch (cadErr) {
      setError(cadErr instanceof Error ? cadErr.message : "Failed to fetch product photo.");
    } finally {
      setCadPhotoLoading(false);
    }
  }

  function requestClose() {
    if (saving) return;
    if (!dirty) {
      onClose();
      return;
    }
    setConfirmClose(true);
  }

  const dialogRef = useDialogA11y<HTMLElement>({ open: !confirmClose, onEscape: requestClose });

  const publicUrl = `/dpp/${encodeURIComponent(milRef)}`;
  const absolutePublicUrl = typeof window === "undefined" ? publicUrl : `${window.location.origin}${publicUrl}`;

  return (
    <div className="fixed inset-0 z-50">
      <button type="button" aria-label="Close page settings" className="absolute inset-0 bg-[#173127]/40" onClick={requestClose} />
      <aside
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="page-settings-title"
        className="absolute inset-y-0 right-0 flex w-full max-w-lg flex-col overflow-y-auto bg-paper shadow-[0_0_60px_rgba(23,49,39,0.25)]"
      >
        <header className="flex items-start justify-between gap-4 border-b border-[#dfe3da] px-6 py-5">
          <div>
            <p className="text-[11px] sm:text-[10px] font-extrabold tracking-[0.16em] text-muted">DPP PAGE SETTINGS</p>
            <h2 id="page-settings-title" className="mt-1 font-[family-name:var(--font-manrope)] text-xl font-bold tracking-[-0.02em]">
              {milRef}
            </h2>
            <p className="mt-1 text-xs text-muted">Set up the public DPP page for this MilRef.</p>
          </div>
          <button
            type="button"
            onClick={requestClose}
            aria-label="Close"
            className="flex h-11 w-11 shrink-0 sm:h-9 sm:w-9 items-center justify-center rounded-full border border-[#dfe3da] text-forest transition hover:bg-[#eef1e7]"
          >
            <X size={16} />
          </button>
        </header>

        <div className="flex-1 space-y-5 px-6 py-5">
          {loading ? (
            <div className="flex flex-col items-center justify-center gap-3 py-16 text-muted">
              <Loader2 size={26} className="animate-spin text-forest" />
              <p className="text-sm font-semibold">Loading page settings…</p>
            </div>
          ) : (
            <>
              <div>
                <label htmlFor="page-title" className="mb-1.5 block text-xs font-bold text-ink">
                  Page title
                </label>
                <input
                  id="page-title"
                  value={title}
                  onChange={(event) => {
                    setTitle(event.target.value);
                    setDirty(true);
                  }}
                  placeholder="Product / passport title"
                  className={fieldClass}
                />
              </div>

              <div>
                <label htmlFor="page-intro" className="mb-1.5 block text-xs font-bold text-ink">
                  Intro (Optional)
                </label>
                <textarea
                  id="page-intro"
                  value={intro}
                  onChange={(event) => {
                    setIntro(event.target.value);
                    setDirty(true);
                  }}
                  rows={2}
                  placeholder="Optional brief introduction shown above passport metadata"
                  className="w-full rounded-lg border border-[#d8dfcf] bg-white px-3 py-2 text-base font-medium outline-none transition focus:border-forest focus:ring-4 focus:ring-[#174f3a]/10 sm:text-sm"
                />
              </div>

              {/* Individual Custom Passport Fields */}
              <div className="rounded-xl border border-[#e2e7d8] bg-[#f8faf5] p-3.5 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold uppercase tracking-wider text-forest">Passport Metadata Fields</span>
                  <span className="text-[10px] text-muted">Leave empty to use ERP defaults</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="custom-passport-id" className="mb-1 block text-[11px] font-bold text-ink">
                      Passport ID / Code
                    </label>
                    <input
                      id="custom-passport-id"
                      value={customPassportId}
                      onChange={(e) => {
                        setCustomPassportId(e.target.value);
                        setDirty(true);
                      }}
                      placeholder={milRef.split("-")[0] || milRef}
                      className={fieldClass}
                    />
                  </div>

                  <div>
                    <label htmlFor="custom-po-number" className="mb-1 block text-[11px] font-bold text-ink">
                      GTI PO
                    </label>
                    <input
                      id="custom-po-number"
                      value={customPoNumber}
                      onChange={(e) => {
                        setCustomPoNumber(e.target.value);
                        setDirty(true);
                      }}
                      placeholder="e.g. GTI4D20260430-01"
                      className={fieldClass}
                    />
                  </div>

                  <div>
                    <label htmlFor="custom-fabric-ref" className="mb-1 block text-[11px] font-bold text-ink">
                      Fabric / Batch Ref
                    </label>
                    <input
                      id="custom-fabric-ref"
                      value={customFabricRef}
                      onChange={(e) => {
                        setCustomFabricRef(e.target.value);
                        setDirty(true);
                      }}
                      placeholder="e.g. 1569W-FB210260000587"
                      className={fieldClass}
                    />
                  </div>

                  <div>
                    <label htmlFor="custom-material-id" className="mb-1 block text-[11px] font-bold text-ink">
                      Material ID
                    </label>
                    <input
                      id="custom-material-id"
                      value={customMaterialId}
                      onChange={(e) => {
                        setCustomMaterialId(e.target.value);
                        setDirty(true);
                      }}
                      placeholder="e.g. 1000103424"
                      className={fieldClass}
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label htmlFor="custom-fiber" className="mb-1 block text-[11px] font-bold text-ink">
                      Fiber Composition
                    </label>
                    <input
                      id="custom-fiber"
                      value={customFiberComposition}
                      onChange={(e) => {
                        setCustomFiberComposition(e.target.value);
                        setDirty(true);
                      }}
                      placeholder="e.g. Cotton 55%, Linen 45%"
                      className={fieldClass}
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label htmlFor="custom-scope" className="mb-1 block text-[11px] font-bold text-ink">
                      Traceability Scope Text
                    </label>
                    <input
                      id="custom-scope"
                      value={customTraceabilityScope}
                      onChange={(e) => {
                        setCustomTraceabilityScope(e.target.value);
                        setDirty(true);
                      }}
                      placeholder="e.g. Traced across 1 verified supply-chain facilities"
                      className={fieldClass}
                    />
                  </div>
                </div>
              </div>

              <div>
                <span className="mb-1.5 block text-xs font-bold text-ink">Product photo</span>
                <div className="rounded-xl border border-[#e2e7d8] bg-[#f6f8ef] p-3">
                  {photoData ? (
                    <img
                      src={photoData}
                      alt="Selected product"
                      className="h-44 w-full rounded-lg object-cover"
                    />
                  ) : (
                    <div className="flex h-32 items-center justify-center rounded-lg border border-dashed border-[#c7d0bd] text-xs font-semibold text-muted">
                      No product photo yet
                    </div>
                  )}
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <label
                      htmlFor="product-photo"
                      className={`inline-flex h-11 cursor-pointer sm:h-9 items-center gap-2 rounded-lg border border-forest px-3 text-xs sm:text-[11px] font-extrabold text-forest transition hover:bg-[#eef1e7] ${
                        photoLoading ? "pointer-events-none opacity-60" : ""
                      }`}
                    >
                      {photoLoading ? <Loader2 size={13} className="animate-spin" /> : <ImagePlus size={14} />}
                      {photoData ? "Replace photo" : "Upload photo"}
                    </label>
                    <input
                      id="product-photo"
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handlePhotoChange}
                      className="sr-only"
                    />
                    <select
                      value={photoSource}
                      onChange={(event) => setPhotoSource(event.target.value as "db" | "ftp" | "")}
                      disabled={cadPhotoLoading || photoLoading}
                      aria-label="Product photo data source"
                      className="h-11 rounded-lg border border-[#d8dfcf] bg-white px-2 text-xs font-semibold text-ink outline-none transition focus:border-forest focus:ring-4 focus:ring-[#174f3a]/10 sm:h-9 sm:text-[11px]"
                    >
                      <option value="">Data source…</option>
                      <option value="db">CAD database</option>
                      <option value="ftp">FTP</option>
                    </select>
                    <button
                      type="button"
                      onClick={handleFetchCadPhoto}
                      disabled={cadPhotoLoading || photoLoading || !photoSource}
                      title="Fetch product fabric appearance photo from the selected data source"
                      className="inline-flex h-11 items-center sm:h-9 gap-1.5 rounded-lg border border-[#3b7c62] bg-[#f0f6f2] px-3 text-xs sm:text-[11px] font-extrabold text-forest transition hover:bg-[#e2ede6] disabled:opacity-60"
                    >
                      {cadPhotoLoading ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}
                      Fetch photo
                    </button>
                    {photoData && (
                      <button
                        type="button"
                        onClick={() => {
                          setPhotoData(null);
                          setDirty(true);
                        }}
                        className="inline-flex h-11 items-center sm:h-9 gap-1.5 rounded-lg border border-[#e8c5ad] px-3 text-xs sm:text-[11px] font-extrabold text-[#8a4b3a] transition hover:bg-[#f4ded6]"
                      >
                        <Trash2 size={13} /> Remove
                      </button>
                    )}
                  </div>
                  <p className="mt-2 text-[11px] sm:text-[10px] leading-4 text-muted">
                    JPG, PNG, or WebP. The image is resized and compressed automatically.
                  </p>
                </div>
              </div>

              <div>
                <label htmlFor="style-name" className="mb-1.5 block text-xs font-bold text-ink">
                  Style name
                </label>
                <input
                  id="style-name"
                  value={styleName}
                  onChange={(event) => {
                    setStyleName(event.target.value);
                    setDirty(true);
                  }}
                  placeholder={defaultTitle}
                  className={fieldClass}
                />
                <p className="mt-1.5 text-[11px] sm:text-[10px] leading-4 text-muted">
                  Title shown on the Product tab of the public DPP page. Leave blank to use the ERP style.
                </p>
              </div>

              <div>
                <div className="mb-1.5 flex items-baseline justify-between gap-3">
                  <span className="text-xs font-bold text-ink">Material composition</span>
                  {fibres.length > 0 && (
                    <span className="text-[11px] sm:text-[10px] font-bold text-muted">
                      {fibres.length} item{fibres.length === 1 ? "" : "s"} · {compositionTotal}%
                    </span>
                  )}
                </div>
                {fibres.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-[#d8dfcf] px-4 py-3 text-xs text-muted">
                    No fibre composition data from the ERP for this MilRef.
                  </div>
                ) : (
                  <div className="space-y-3">
                    <p className="text-[11px] sm:text-[10px] leading-4 text-muted">
                      Each fibre row in ERP appears here automatically. Add rows in ERP to extend the composition.
                    </p>
                    {compositionTotal !== 100 && (
                      <div className="rounded-lg border border-[#e8d9b0] bg-[#faf3d8] px-3 py-2 text-[11px] sm:text-[10px] font-medium text-[#6b5722]">
                        Composition totals {compositionTotal}% — check the fibre data in ERP.
                      </div>
                    )}
                    {fibres.map((fibre, index) => {
                      const key = String(fibre.seqNo ?? index);

                      return (
                        <div key={key} className="rounded-xl border border-[#e2e7d8] bg-[#f6f8ef] p-3">
                          <div className="flex items-baseline justify-between gap-3">
                            <p className="text-xs font-bold text-ink">{fibre.fibreType ?? "Fibre"}</p>
                            <p className="text-xs font-extrabold text-forest">{fibre.percentage ?? 0}%</p>
                          </div>
                          {fibre.sourceLot ? (
                            <p className="mt-0.5 text-[11px] sm:text-[10px] text-muted">Yarn Count {fibre.sourceLot}</p>
                          ) : null}
                          <textarea
                            value={compositionNotes[key] ?? ""}
                            onChange={(event) => {
                              const value = event.target.value;
                              setCompositionNotes((current) => ({ ...current, [key]: value }));
                              setDirty(true);
                            }}
                            rows={2}
                            placeholder="Describe this material (origin, process, certification...)"
                            className="mt-2 w-full rounded-lg border border-[#d8dfcf] bg-white px-3 py-2 text-base font-medium outline-none transition focus:border-forest focus:ring-4 focus:ring-[#174f3a]/10 sm:text-xs"
                          />
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div>
                <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-xs font-bold text-ink">Certifications</span>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] sm:text-[10px] font-bold text-muted">
                      {visibleCertifications.length} of {DPP_CERTIFICATIONS.length} shown
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setVisibleCertifications(DPP_CERTIFICATION_IDS);
                        setDirty(true);
                      }}
                      className="text-[11px] sm:text-[10px] font-extrabold text-forest underline-offset-2 hover:underline"
                    >
                      Select all
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setVisibleCertifications([]);
                        setDirty(true);
                      }}
                      className="text-[11px] sm:text-[10px] font-extrabold text-[#8a4b3a] underline-offset-2 hover:underline"
                    >
                      Clear
                    </button>
                  </div>
                </div>
                <p className="mb-2 text-[11px] sm:text-[10px] leading-4 text-muted">
                  Choose the certifications shown on the Badges tab of the public DPP page.
                </p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {DPP_CERTIFICATIONS.map((certification) => {
                    const checked = visibleCertifications.includes(certification.id);

                    return (
                      <label
                        key={certification.id}
                        className={`flex cursor-pointer items-center gap-2 rounded-xl border p-2 transition ${
                          checked
                            ? "border-forest bg-[#eef4e7]"
                            : "border-[#e2e7d8] bg-white hover:bg-[#f6f8ef]"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleCertification(certification.id)}
                          className="h-4 w-4 shrink-0 accent-[#174f3a]"
                        />
                        <span className="flex h-10 w-12 shrink-0 items-center justify-center rounded-lg bg-white p-1">
                          <img
                            src={certification.logo}
                            alt=""
                            className="max-h-full max-w-full object-contain"
                          />
                        </span>
                        <span className="min-w-0 text-[11px] sm:text-[10px] font-semibold leading-4 text-ink">
                          {certification.label}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div>
                <label htmlFor="page-status" className="mb-1.5 block text-xs font-bold text-ink">
                  Status
                </label>
                <select
                  id="page-status"
                  value={status}
                  onChange={(event) => {
                    setStatus(event.target.value as DppPageStatus);
                    setDirty(true);
                  }}
                  className={fieldClass}
                >
                  <option value="draft">Draft — not publicly accessible</option>
                  <option value="published" disabled={!canPublish}>
                    Published — public DPP page live
                  </option>
                </select>
              </div>

              {!traceabilityAvailable && (
                <div className="rounded-xl border border-[#e8c5ad] bg-[#f4ded6] px-4 py-3 text-xs font-medium leading-5 text-[#8a4b3a]">
                  No traceability data found for this MilRef in the DPP database. Publishing is disabled; save the page as
                  Draft or fix the source data in tesdatt5 first.
                </div>
              )}

              {traceabilityAvailable && mappedNodeCount === 0 && (
                <div className="rounded-xl border border-[#e8d9b0] bg-[#faf3d8] px-4 py-3 text-xs font-medium leading-5 text-[#6b5722]">
                  Open Map DPP Journey and confirm the mapping to enable publishing. Journey stages are derived from ERP roles.
                </div>
              )}

              {traceabilityAvailable && !traceabilityGate.allowed && (
                <div className="rounded-xl border border-[#e8d9b0] bg-[#faf3d8] px-4 py-3 text-xs font-medium leading-5 text-[#6b5722]">
                  {traceabilityGateMessage(traceabilityGate)}
                </div>
              )}

              {publishBlocked && status === "published" && (
                <div className="rounded-xl border border-[#e8c5ad] bg-[#f4ded6] px-4 py-3 text-xs font-medium leading-5 text-[#8a4b3a]">
                  This page is set to Published but cannot be published yet. Switch to Draft or complete the requirements
                  above.
                </div>
              )}

              <div className="rounded-xl border border-[#e2e7d8] bg-[#f6f8ef] p-4">
                <p className="text-[10px] sm:text-[9px] font-extrabold uppercase tracking-[0.12em] text-muted">Public URL</p>
                <p className="mt-1 break-all text-xs font-semibold text-forest">{publicUrl}</p>
                {savedPage?.status === "published" ? (
                  <a
                    href={publicUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-3 inline-flex items-center gap-1.5 text-xs sm:text-[11px] font-extrabold text-forest underline-offset-2 hover:underline"
                  >
                    Open public page <ExternalLink size={13} />
                  </a>
                ) : (
                  <p className="mt-2 text-[11px] sm:text-[10px] text-muted">Publish the page to make this URL live.</p>
                )}
              </div>

              <DppQrCode
                value={absolutePublicUrl}
                fileName={milRef}
                note={
                  savedPage?.status === "published"
                    ? "This QR code points to the live public page."
                    : "Publish this page to make the QR code work."
                }
              />

              {error && (
                <div role="alert" className="rounded-xl border border-[#e8c5ad] bg-[#f4ded6] px-4 py-3 text-sm font-medium text-[#8a4b3a]">
                  {error}
                </div>
              )}
            </>
          )}
        </div>

        <footer className="sticky bottom-0 flex items-center justify-end gap-2 border-t border-[#dfe3da] bg-paper px-6 py-4">
          <button
            type="button"
            onClick={requestClose}
            className="h-11 rounded-lg sm:h-10 border border-[#d8dfcf] px-4 text-xs font-extrabold text-ink transition hover:bg-[#f6f8ef]"
          >
            Close
          </button>
          <button
            type="button"
            onClick={save}
            disabled={saving || loading || photoLoading || publishBlocked}
            className="inline-flex h-11 items-center sm:h-10 gap-2 rounded-lg bg-forest px-4 text-xs font-extrabold text-white transition hover:bg-[#123e2d] disabled:opacity-60"
          >
            {saving && <Loader2 size={14} className="animate-spin" />}
            Save page
          </button>
        </footer>
      </aside>

      <ConfirmDialog
        open={confirmClose}
        title="Discard unsaved changes?"
        message="Page settings changes are not saved. Closing the panel will discard them."
        confirmLabel="Discard changes"
        cancelLabel="Keep editing"
        onConfirm={() => {
          setConfirmClose(false);
          onClose();
        }}
        onCancel={() => setConfirmClose(false)}
      />
    </div>
  );
}
