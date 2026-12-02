"use client";

import { Check, Download, FileText, Globe, Loader2, Lock, Maximize2, Minus, Plus, Unlock, X } from "lucide-react";
import { toPng } from "html-to-image";
import { jsPDF } from "jspdf";
import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { useDialogA11y } from "@/components/useDialogA11y";
import type { DppStage, TraceabilityNode, TraceabilityRecord } from "@/types/traceability";
import { DPP_STAGE_LABELS } from "@/types/traceability";

export interface WorkflowDraft {
  stage: DppStage | "";
  process: string;
  notes: string;
}

interface TraceabilityWorkflowPreviewProps {
  record: TraceabilityRecord;
  drafts: Record<number, WorkflowDraft>;
  onClose: () => void;
}

type MappedEntry = {
  node: TraceabilityNode;
  draft: WorkflowDraft;
  stage: DppStage;
};

// [MODIFIED | 2026-12-02 13:18 | Author: Nafiis Abyan] - Ubah struktur Tier menjadi Stage Group bergaya swimlane Downstream-to-Upstream (Manufacturing -> Raw material) dengan warna pastel
type StageGroup = {
  id: string;
  label: string;
  stages: DppStage[];
  bgColor: string;
  optional?: boolean;
};

// [MODIFIED | 2026-12-02 13:53 | Author: Nafiis Abyan] - Pisahkan kolom Vendor dan Garment manufacturing setelah Fabric processing
const STAGE_GROUPS: StageGroup[] = [
  {
    id: "brand",
    label: "Brand / Customer",
    stages: ["customer", "other"],
    bgColor: "#f3f4f8",
    optional: true,
  },
  {
    id: "vendor",
    label: "Vendor",
    stages: ["vendor"],
    bgColor: "#f5f3f9",
    optional: true,
  },
  {
    id: "garment_manufacturing",
    label: "Garment manufacturing",
    stages: ["garment"],
    bgColor: "#f7f1ec",
  },
  // [MODIFIED | 2026-12-02 13:56 | Author: Nafiis Abyan] - Urutkan sub-stage dari downstream ke upstream (dyeing -> fabric, yarn_trader -> spinner)
  {
    id: "fabric",
    label: "Fabric processing",
    stages: ["dyeing", "fabric"],
    bgColor: "#fcf6e9",
  },
  {
    id: "yarn",
    label: "Yarn processing",
    stages: ["yarn_trader", "spinner"],
    bgColor: "#f3f5f8",
  },
  {
    id: "raw",
    label: "Raw material processing",
    stages: ["trader", "ginner", "farm"],
    bgColor: "#eef7f0",
  },
];

const CARD_WIDTH = 248;
const CARD_HEIGHT = 186;
const CARD_GAP_Y = 20;
const SUB_COL_GAP = 64;
const STAGE_PAD_X = 28;
const STAGE_HEADER_HEIGHT = 48;
const STAGE_BOTTOM_PAD = 28;
const CANVAS_PAD = 28;
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 2;
const ZOOM_STEP = 0.1;

function initials(value: string): string {
  const words = value
    .split(/[\s/&.-]+/)
    .map((word) => word.trim())
    .filter(Boolean);

  if (words.length === 0) return "NA";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();

  return words
    .slice(0, 2)
    .map((word) => word[0])
    .join("")
    .toUpperCase();
}

function currency(value: number | null): string {
  return value === null ? "—" : value.toLocaleString("en-US");
}

// [ADDED | 2026-12-02 13:18 | Author: Nafiis Abyan] - Render bendera negara berbasis SVG agar konsisten di Windows dan saat export PNG/PDF
function CountryFlag({ country }: { country: string | null }) {
  const normalized = (country ?? "").trim().toLowerCase();

  if (normalized === "indonesia" || normalized === "id") {
    return (
      <svg viewBox="0 0 24 16" className="h-3 w-4 shrink-0 rounded-[2px] border border-black/10" aria-hidden="true">
        <rect width="24" height="8" fill="#e11d48" />
        <rect y="8" width="24" height="8" fill="#ffffff" />
      </svg>
    );
  }

  if (normalized === "vietnam" || normalized === "vn") {
    return (
      <svg viewBox="0 0 24 16" className="h-3 w-4 shrink-0 rounded-[2px] border border-black/10" aria-hidden="true">
        <rect width="24" height="16" fill="#da251d" />
        <polygon points="12,3.2 13.4,7.4 17.8,7.4 14.2,9.9 15.6,14 12,11.5 8.4,14 9.8,9.9 6.2,7.4 10.6,7.4" fill="#ffff00" />
      </svg>
    );
  }

  if (normalized === "china" || normalized === "cn" || normalized === "prc") {
    return (
      <svg viewBox="0 0 24 16" className="h-3 w-4 shrink-0 rounded-[2px] border border-black/10" aria-hidden="true">
        <rect width="24" height="16" fill="#de2910" />
        <polygon points="5,2.5 5.8,4.9 8.3,4.9 6.3,6.4 7,8.8 5,7.3 3,8.8 3.7,6.4 1.7,4.9 4.2,4.9" fill="#ffde00" />
      </svg>
    );
  }

  if (normalized === "australia" || normalized === "au") {
    return (
      <svg viewBox="0 0 24 16" className="h-3 w-4 shrink-0 rounded-[2px] border border-black/10" aria-hidden="true">
        <rect width="24" height="16" fill="#012169" />
        <path d="M0,0 L11,7 M11,0 L0,7" stroke="#ffffff" strokeWidth="1.5" />
        <path d="M5.5,0 V7 M0,3.5 H11" stroke="#ffffff" strokeWidth="2.2" />
        <path d="M5.5,0 V7 M0,3.5 H11" stroke="#c8102e" strokeWidth="1.2" />
        <circle cx="18" cy="4.5" r="1" fill="#ffffff" />
        <circle cx="20.5" cy="7.5" r="0.9" fill="#ffffff" />
        <circle cx="17.5" cy="11.5" r="1.1" fill="#ffffff" />
        <circle cx="5.5" cy="11.5" r="1.4" fill="#ffffff" />
      </svg>
    );
  }

  if (normalized === "india" || normalized === "in") {
    return (
      <svg viewBox="0 0 24 16" className="h-3 w-4 shrink-0 rounded-[2px] border border-black/10" aria-hidden="true">
        <rect width="24" height="5.33" fill="#ff9933" />
        <rect y="5.33" width="24" height="5.34" fill="#ffffff" />
        <rect y="10.67" width="24" height="5.33" fill="#138808" />
        <circle cx="12" cy="8" r="1.8" fill="none" stroke="#000080" strokeWidth="0.8" />
      </svg>
    );
  }

  if (normalized === "pakistan" || normalized === "pk") {
    return (
      <svg viewBox="0 0 24 16" className="h-3 w-4 shrink-0 rounded-[2px] border border-black/10" aria-hidden="true">
        <rect width="24" height="16" fill="#01411c" />
        <rect width="6" height="16" fill="#ffffff" />
        <circle cx="15" cy="8" r="3.6" fill="#ffffff" />
        <circle cx="16.2" cy="7.3" r="3.1" fill="#01411c" />
      </svg>
    );
  }

  if (normalized === "united states" || normalized === "usa" || normalized === "us") {
    return (
      <svg viewBox="0 0 24 16" className="h-3 w-4 shrink-0 rounded-[2px] border border-black/10" aria-hidden="true">
        <rect width="24" height="16" fill="#ffffff" />
        <rect y="0" width="24" height="2.3" fill="#b22234" />
        <rect y="4.6" width="24" height="2.3" fill="#b22234" />
        <rect y="9.2" width="24" height="2.3" fill="#b22234" />
        <rect y="13.7" width="24" height="2.3" fill="#b22234" />
        <rect width="10.5" height="8.8" fill="#3c3b6e" />
      </svg>
    );
  }

  if (normalized === "brazil" || normalized === "br") {
    return (
      <svg viewBox="0 0 24 16" className="h-3 w-4 shrink-0 rounded-[2px] border border-black/10" aria-hidden="true">
        <rect width="24" height="16" fill="#009c3b" />
        <polygon points="12,2 21,8 12,14 3,8" fill="#ffdf00" />
        <circle cx="12" cy="8" r="3.2" fill="#002776" />
      </svg>
    );
  }

  // [ADDED | 2026-12-02 13:53 | Author: Nafiis Abyan] - Tambah bendera South Korea, Singapore, dan Switzerland
  if (normalized === "south korea" || normalized === "korea" || normalized === "kr") {
    return (
      <svg viewBox="0 0 24 16" className="h-3 w-4 shrink-0 rounded-[2px] border border-black/10" aria-hidden="true">
        <rect width="24" height="16" fill="#ffffff" />
        <circle cx="12" cy="8" r="3.6" fill="#cd2e3a" />
        <path d="M 8.4 8 A 3.6 3.6 0 0 0 15.6 8 A 1.8 1.8 0 0 1 12 8 A 1.8 1.8 0 0 0 8.4 8 Z" fill="#0047a0" />
      </svg>
    );
  }

  if (normalized === "singapore" || normalized === "sg") {
    return (
      <svg viewBox="0 0 24 16" className="h-3 w-4 shrink-0 rounded-[2px] border border-black/10" aria-hidden="true">
        <rect width="24" height="8" fill="#ef3340" />
        <rect y="8" width="24" height="8" fill="#ffffff" />
        <circle cx="5.2" cy="4" r="2.3" fill="#ffffff" />
        <circle cx="6.1" cy="4" r="2" fill="#ef3340" />
      </svg>
    );
  }

  if (normalized === "switzerland" || normalized === "ch") {
    return (
      <svg viewBox="0 0 24 16" className="h-3 w-4 shrink-0 rounded-[2px] border border-black/10" aria-hidden="true">
        <rect width="24" height="16" fill="#da291c" />
        <rect x="10.2" y="3.2" width="3.6" height="9.6" fill="#ffffff" />
        <rect x="7.2" y="6.2" width="9.6" height="3.6" fill="#ffffff" />
      </svg>
    );
  }

  return <Globe size={12} className="shrink-0 text-[#6b7280]" aria-hidden="true" />;
}

export default function TraceabilityWorkflowPreview({ record, drafts, onClose }: TraceabilityWorkflowPreviewProps) {
  const mapped: MappedEntry[] = record.nodes.flatMap((node) => {
    const draft = drafts[node.id];

    if (!draft?.stage) {
      return [];
    }

    return [{ node, draft, stage: draft.stage }];
  });

  // [MODIFIED | 2026-12-02 13:18 | Author: Nafiis Abyan] - Hitung layout swimlane horizontal (sub-kolom per kedalaman rantai di dalam stage)
  const visibleGroups = STAGE_GROUPS.filter((group) => {
    if (!group.optional) return true;
    return mapped.some((entry) => group.stages.includes(entry.stage));
  });

  const stageByNodeId = new Map<number, string>();
  const entryBySeq = new Map<number, MappedEntry>();

  for (const entry of mapped) {
    const group = visibleGroups.find((g) => g.stages.includes(entry.stage));
    if (group) {
      stageByNodeId.set(entry.node.id, group.id);
    }
    if (entry.node.seqNo !== null) {
      entryBySeq.set(entry.node.seqNo, entry);
    }
  }

  const columns = visibleGroups.map((group) => {
    const entries = mapped
      .filter((entry) => group.stages.includes(entry.stage))
      .sort((a, b) => (a.node.seqNo ?? Number.MAX_SAFE_INTEGER) - (b.node.seqNo ?? Number.MAX_SAFE_INTEGER));

    // [MODIFIED | 2026-12-02 14:06 | Author: Nafiis Abyan] - Gunakan rantai upstreamSeqNos intra-stage untuk sub-kolom (fallback ke stageRank hanya jika tidak ada relasi intra-stage)
    const hasIntraStageEdge = entries.some((entry) =>
      entry.node.upstreamSeqNos.some((upSeq) => {
        const upEntry = entryBySeq.get(upSeq);
        return upEntry && stageByNodeId.get(upEntry.node.id) === group.id && upEntry.node.id !== entry.node.id;
      }),
    );

    const subColOf = new Map<number, number>();
    for (const entry of entries) {
      const stageRank = hasIntraStageEdge ? 0 : Math.max(0, group.stages.indexOf(entry.stage));
      subColOf.set(entry.node.id, stageRank);
    }

    // [MODIFIED | 2026-12-02 14:03 | Author: Nafiis Abyan] - Geser sub-kolom sesuai arah seqNo (downstream di kiri, upstream di kanan) agar tidak membalik Dyeing/Weaver & Yarn Trader/Spinner
    for (let pass = 0; pass < entries.length; pass += 1) {
      for (const entry of entries) {
        const currentCol = subColOf.get(entry.node.id) ?? 0;
        const entrySeq = entry.node.seqNo;
        for (const upSeq of entry.node.upstreamSeqNos) {
          const upEntry = entryBySeq.get(upSeq);
          if (upEntry && stageByNodeId.get(upEntry.node.id) === group.id && upEntry.node.id !== entry.node.id) {
            const upCol = subColOf.get(upEntry.node.id) ?? 0;
            const upNodeSeq = upEntry.node.seqNo;
            if (entrySeq !== null && upNodeSeq !== null && upNodeSeq < entrySeq) {
              if (currentCol <= upCol) {
                subColOf.set(entry.node.id, upCol + 1);
              }
            } else if (upCol <= currentCol) {
              subColOf.set(upEntry.node.id, currentCol + 1);
            }
          }
        }
      }
    }

    // Normalisasi sub-kolom agar rapat mulai dari 0
    const usedSubCols = Array.from(new Set(subColOf.values())).sort((a, b) => a - b);
    const subColIndexMap = new Map(usedSubCols.map((val, idx) => [val, idx]));
    const subColCount = Math.max(1, usedSubCols.length);

    const rowsBySubCol = new Map<number, MappedEntry[]>();
    for (const entry of entries) {
      const normalizedSubCol = subColIndexMap.get(subColOf.get(entry.node.id) ?? 0) ?? 0;
      const list = rowsBySubCol.get(normalizedSubCol) ?? [];
      list.push(entry);
      rowsBySubCol.set(normalizedSubCol, list);
    }

    const width =
      STAGE_PAD_X * 2 + subColCount * CARD_WIDTH + (subColCount - 1) * SUB_COL_GAP;

    return {
      ...group,
      entries,
      subColCount,
      rowsBySubCol,
      width,
    };
  });

  const maxRows = Math.max(
    1,
    ...columns.flatMap((col) => Array.from(col.rowsBySubCol.values()).map((list) => list.length)),
  );
  const stageHeight = STAGE_HEADER_HEIGHT + maxRows * CARD_HEIGHT + (maxRows - 1) * CARD_GAP_Y + STAGE_BOTTOM_PAD;

  const columnOffsets = columns.reduce<number[]>((acc, col, index) => {
    const startX = index === 0 ? CANVAS_PAD : acc[index - 1] + columns[index - 1].width;
    acc.push(startX);
    return acc;
  }, []);

  const lastColIndex = columns.length - 1;
  const canvasWidth =
    lastColIndex >= 0
      ? columnOffsets[lastColIndex] + columns[lastColIndex].width + CANVAS_PAD
      : CANVAS_PAD * 2;
  const canvasHeight = CANVAS_PAD * 2 + stageHeight;

  const positions = new Map<number, { x: number; y: number; column: number; subCol: number; row: number }>();

  // [MODIFIED | 2026-12-02 14:17 | Author: Nafiis Abyan] - Urutkan baris per sub-kolom mengikuti posisi row parent sebelah kiri agar garis tidak saling menyilang
  columns.forEach((col, colIndex) => {
    const colStartX = columnOffsets[colIndex];
    const subColKeys = Array.from(col.rowsBySubCol.keys()).sort((a, b) => a - b);

    for (const subCol of subColKeys) {
      const list = col.rowsBySubCol.get(subCol) ?? [];
      const sorted = [...list].sort((a, b) => {
        const avgRow = (entry: MappedEntry): number => {
          const parentRows = entry.node.upstreamSeqNos
            .map((seq) => entryBySeq.get(seq))
            .filter((p): p is MappedEntry => Boolean(p))
            .map((p) => positions.get(p.node.id)?.row)
            .filter((r): r is number => r !== undefined);
          if (parentRows.length === 0) return Number.MAX_SAFE_INTEGER;
          return parentRows.reduce((sum, r) => sum + r, 0) / parentRows.length;
        };

        const rowDiff = avgRow(a) - avgRow(b);
        if (rowDiff !== 0) return rowDiff;
        return (a.node.seqNo ?? Number.MAX_SAFE_INTEGER) - (b.node.seqNo ?? Number.MAX_SAFE_INTEGER);
      });

      sorted.forEach((entry, row) => {
        const x = colStartX + STAGE_PAD_X + subCol * (CARD_WIDTH + SUB_COL_GAP);
        const y = CANVAS_PAD + STAGE_HEADER_HEIGHT + row * (CARD_HEIGHT + CARD_GAP_Y);
        positions.set(entry.node.id, { x, y, column: colIndex, subCol, row });
      });
    }
  });

  type EdgeItem = {
    key: string;
    d: string;
    midX: number;
    midY: number;
  };

  const edges: EdgeItem[] = [];
  const edgeKeys = new Set<string>();

  // [MODIFIED | 2026-12-02 13:56 | Author: Nafiis Abyan] - Normalisasi arah edge agar semua panah konsisten mengarah ke kanan (downstream -> upstream)
  const addEdge = (aId: number, bId: number) => {
    if (aId === bId) return;

    const posA = positions.get(aId);
    const posB = positions.get(bId);
    if (!posA || !posB) return;

    const fromId = posA.x <= posB.x ? aId : bId;
    const toId = posA.x <= posB.x ? bId : aId;
    const left = posA.x <= posB.x ? posA : posB;
    const right = posA.x <= posB.x ? posB : posA;

    const key = `${fromId}-${toId}`;
    if (edgeKeys.has(key)) return;

    let d: string;
    let midX: number;
    let midY: number;

    if (left.x < right.x) {
      const x1 = left.x + CARD_WIDTH;
      const y1 = left.y + CARD_HEIGHT / 2;
      const x2 = right.x;
      const y2 = right.y + CARD_HEIGHT / 2;
      const dx = Math.max(28, (x2 - x1) * 0.48);
      const cx1 = x1 + dx;
      const cx2 = x2 - dx;
      d = `M ${x1} ${y1} C ${cx1} ${y1}, ${cx2} ${y2}, ${x2} ${y2}`;

      // [MODIFIED | 2026-12-02 14:17 | Author: Nafiis Abyan] - Pilih titik badge centang pada kurva yang bebas dari kotak kartu mana pun
      const pointAt = (t: number) => {
        const mt = 1 - t;
        return {
          x: mt * mt * mt * x1 + 3 * mt * mt * t * cx1 + 3 * mt * t * t * cx2 + t * t * t * x2,
          y: mt * mt * mt * y1 + 3 * mt * mt * t * y1 + 3 * mt * t * t * y2 + t * t * t * y2,
        };
      };

      const isClearOfCards = (px: number, py: number) => {
        const pad = 12;
        for (const card of positions.values()) {
          if (px >= card.x - pad && px <= card.x + CARD_WIDTH + pad && py >= card.y - pad && py <= card.y + CARD_HEIGHT + pad) {
            return false;
          }
        }
        return true;
      };

      const candidates = [0.5, 0.82, 0.18, 0.72, 0.28, 0.9, 0.1];
      let chosen = pointAt(0.5);
      for (const t of candidates) {
        const pt = pointAt(t);
        if (isClearOfCards(pt.x, pt.y)) {
          chosen = pt;
          break;
        }
      }
      midX = chosen.x;
      midY = chosen.y;
    } else {
      const x = left.x + CARD_WIDTH / 2;
      const y1 = left.y < right.y ? left.y + CARD_HEIGHT : left.y;
      const y2 = left.y < right.y ? right.y : right.y + CARD_HEIGHT;
      d = `M ${x} ${y1} L ${x} ${y2}`;
      midX = x;
      midY = (y1 + y2) / 2;
    }

    edgeKeys.add(key);
    edges.push({ key, d, midX, midY });
  };

  // [MODIFIED | 2026-12-02 14:08 | Author: Nafiis Abyan] - Bangun edge murni dari upstreamSeqNos (上游序号) DB tanpa fallback otomatis antar kolom
  for (const entry of mapped) {
    for (const upSeq of entry.node.upstreamSeqNos) {
      const upEntry = entryBySeq.get(upSeq);
      if (upEntry) {
        addEdge(entry.node.id, upEntry.node.id);
      }
    }
  }

  const unmapped = record.nodes.length - mapped.length;
  const contentWidth = canvasWidth;

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);
  const interactedRef = useRef(false);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 24, y: 24 });
  const [dragging, setDragging] = useState(false);
  const [locked, setLocked] = useState(false);
  const [exporting, setExporting] = useState<"png" | "pdf" | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const dialogRef = useDialogA11y<HTMLDivElement>({ open: true, onEscape: onClose });

  const applyFit = useCallback(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;

    const availableWidth = Math.max(1, viewport.clientWidth - 48);
    const availableHeight = Math.max(1, viewport.clientHeight - 48);
    const fitted = Math.min(1, availableWidth / contentWidth, availableHeight / canvasHeight);
    const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, fitted));

    const offsetX = Math.max(24, (viewport.clientWidth - contentWidth * nextZoom) / 2);
    const offsetY = Math.max(24, (viewport.clientHeight - canvasHeight * nextZoom) / 2);

    setZoom(nextZoom);
    setPan({ x: offsetX, y: offsetY });
    interactedRef.current = false;
  }, [canvasHeight, contentWidth]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;

    const frame = window.requestAnimationFrame(() => {
      if (!interactedRef.current) applyFit();
    });
    const observer = new ResizeObserver(() => {
      if (!interactedRef.current) applyFit();
    });
    observer.observe(viewport);

    return () => {
      window.cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [applyFit]);

  function changeZoom(delta: number) {
    interactedRef.current = true;
    setZoom((current) => {
      const next = Number((current + delta).toFixed(2));
      return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, next));
    });
  }

  function handlePointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (locked || event.button !== 0) return;
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: pan.x,
      originY: pan.y,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragging(true);
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    interactedRef.current = true;
    setPan({
      x: drag.originX + (event.clientX - drag.startX),
      y: drag.originY + (event.clientY - drag.startY),
    });
  }

  function handlePointerUp(event: ReactPointerEvent<HTMLDivElement>) {
    if (dragRef.current?.pointerId !== event.pointerId) return;
    dragRef.current = null;
    setDragging(false);
  }

  const exportBase = (record.milRef || "dpp-workflow").replace(/[^A-Za-z0-9._-]+/g, "-");

  async function renderExportImage() {
    const node = contentRef.current;
    if (!node) return null;
    return toPng(node, {
      pixelRatio: 2,
      backgroundColor: "#ffffff",
      cacheBust: true,
      style: {
        backgroundColor: "#ffffff",
        backgroundImage: "radial-gradient(#e5e7eb 1px, transparent 1px)",
        backgroundSize: "18px 18px",
      },
    });
  }

  async function exportPng() {
    setExportError(null);
    setExporting("png");
    try {
      const dataUrl = await renderExportImage();
      if (!dataUrl) return;
      const link = document.createElement("a");
      link.href = dataUrl;
      link.download = `${exportBase}-workflow.png`;
      link.click();
    } catch {
      setExportError("Failed to create the PNG. Try again.");
    } finally {
      setExporting(null);
    }
  }

  async function exportPdf() {
    setExportError(null);
    setExporting("pdf");
    try {
      const dataUrl = await renderExportImage();
      if (!dataUrl) return;

      const image = new Image();
      image.src = dataUrl;
      await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve();
        image.onerror = () => reject(new Error("Image failed to load"));
      });

      const orientation = image.width >= image.height ? "landscape" : "portrait";
      const pdf = new jsPDF({
        orientation,
        unit: "px",
        format: [image.width, image.height],
        hotfixes: ["px_scaling"],
      });
      pdf.addImage(dataUrl, "PNG", 0, 0, image.width, image.height);
      pdf.save(`${exportBase}-workflow.pdf`);
    } catch {
      setExportError("Failed to create the PDF. Try again.");
    } finally {
      setExporting(null);
    }
  }

  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label="Workflow preview"
      className="fixed inset-0 z-[60] flex flex-col bg-white"
    >
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e5e7eb] bg-white px-6 py-4">
        <div>
          <p className="text-[10px] font-extrabold tracking-[0.18em] text-[#6b7280]">WORKFLOW PREVIEW · READ ONLY</p>
          <h2 className="mt-1 font-[family-name:var(--font-manrope)] text-xl font-bold tracking-[-0.02em] text-[#111827]">
            Order ID: {record.header?.gtiOrderNo || record.milRef}
          </h2>
          <p className="mt-1 text-xs text-[#6b7280]">
            {record.header?.style ? `${record.header.style} · ` : ""}
            {mapped.length} mapped node{mapped.length === 1 ? "" : "s"}
            {unmapped > 0 ? ` · ${unmapped} unmapped hidden` : ""}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void exportPng()}
            disabled={exporting !== null}
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-[#d1d5db] bg-white px-3 text-xs font-bold text-[#1f2937] transition hover:bg-[#f9fafb] disabled:opacity-60"
          >
            {exporting === "png" ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
            PNG
          </button>
          <button
            type="button"
            onClick={() => void exportPdf()}
            disabled={exporting !== null}
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-[#d1d5db] bg-white px-3 text-xs font-bold text-[#1f2937] transition hover:bg-[#f9fafb] disabled:opacity-60"
          >
            {exporting === "pdf" ? <Loader2 size={14} className="animate-spin" /> : <FileText size={14} />}
            PDF
          </button>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#173127] px-4 text-xs font-bold text-white transition hover:bg-[#123e2d]"
          >
            <X size={15} /> Close preview
          </button>
        </div>
      </header>

      {exportError && (
        <div role="alert" className="border-b border-[#e8c5ad] bg-[#f4ded6] px-6 py-2 text-xs font-semibold text-[#8a4b3a]">
          {exportError}
        </div>
      )}

      <div
        ref={viewportRef}
        className={`relative flex-1 touch-none overflow-hidden ${locked ? "cursor-default" : dragging ? "cursor-grabbing" : "cursor-grab"}`}
        style={{
          backgroundColor: "#ffffff",
          backgroundImage: "radial-gradient(#e5e7eb 1px, transparent 1px)",
          backgroundSize: "18px 18px",
        }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      >
        {mapped.length === 0 ? (
          <div className="mx-auto mt-10 flex max-w-lg flex-col items-center gap-3 rounded-2xl border border-dashed border-[#d1d5db] bg-white px-6 py-16 text-center">
            <p className="text-sm font-bold text-[#111827]">No mapped nodes yet</p>
            <p className="text-xs leading-5 text-[#6b7280]">
              Select a DPP stage for at least one journey node, then open Preview again.
            </p>
          </div>
        ) : (
          <div
            className="absolute left-0 top-0 origin-top-left"
            style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}
          >
            <div ref={contentRef} className="relative" style={{ width: contentWidth, height: canvasHeight }}>
              {/* [MODIFIED | 2026-12-02 13:18 | Author: Nafiis Abyan] - Render blok swimlane pastel menyambung per stage */}
              {columns.map((col, colIndex) => (
                <div
                  key={`${col.id}-swimlane`}
                  className="pointer-events-none absolute"
                  style={{
                    left: columnOffsets[colIndex],
                    top: CANVAS_PAD,
                    width: col.width,
                    height: stageHeight,
                    backgroundColor: col.bgColor,
                    borderTopLeftRadius: colIndex === 0 ? 8 : 0,
                    borderBottomLeftRadius: colIndex === 0 ? 8 : 0,
                    borderTopRightRadius: colIndex === columns.length - 1 ? 8 : 0,
                    borderBottomRightRadius: colIndex === columns.length - 1 ? 8 : 0,
                  }}
                >
                  <div className="flex items-center gap-2 px-5 pt-4">
                    <span className="text-xs font-semibold text-[#374151]">{col.label}</span>
                    <span className="text-xs font-bold text-[#6b7280]">{col.entries.length}</span>
                  </div>
                </div>
              ))}

              {/* [MODIFIED | 2026-12-02 13:18 | Author: Nafiis Abyan] - SVG edges dengan arrowhead dan badge centang hijau di tengah garis */}
              <svg className="pointer-events-none absolute inset-0" width={canvasWidth} height={canvasHeight} aria-hidden="true">
                <defs>
                  <marker
                    id="dpp-flow-arrow"
                    viewBox="0 0 10 10"
                    refX="8"
                    refY="5"
                    markerWidth="6"
                    markerHeight="6"
                    orient="auto-start-reverse"
                  >
                    <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill="#4b5563" />
                  </marker>
                </defs>

                {/* [MODIFIED | 2026-12-02 14:11 | Author: Nafiis Abyan] - Render seluruh garis arrow dulu, baru semua badge centang agar centang selalu di atas garis */}
                <g>
                  {edges.map((edge) => (
                    <path
                      key={`${edge.key}-path`}
                      d={edge.d}
                      fill="none"
                      stroke="#4b5563"
                      strokeWidth="1.4"
                      markerEnd="url(#dpp-flow-arrow)"
                    />
                  ))}
                </g>

                {/* [MODIFIED | 2026-12-02 14:12 | Author: Nafiis Abyan] - Setiap arrow line selalu menampilkan badge centang hijau */}
                <g>
                  {edges.map((edge) => (
                    <g key={`${edge.key}-badge`} transform={`translate(${edge.midX}, ${edge.midY})`}>
                      <circle r="8.5" fill="#65b741" stroke="#ffffff" strokeWidth="1.5" />
                      <path
                        d="M -3.5 0.2 L -1 2.7 L 3.8 -2.3"
                        fill="none"
                        stroke="#ffffff"
                        strokeWidth="1.6"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </g>
                  ))}
                </g>
              </svg>

              {/* [MODIFIED | 2026-12-02 13:18 | Author: Nafiis Abyan] - Kartu node bergaya supplier traceability card */}
              {mapped.map((entry) => {
                const pos = positions.get(entry.node.id);
                if (!pos) return null;

                const processLabel = entry.draft.process || entry.node.role || DPP_STAGE_LABELS[entry.stage];
                const materialLine =
                  entry.node.processDescription ||
                  (entry.node.inputLot || entry.node.outputLot
                    ? `${entry.node.inputLot ?? "—"} → ${entry.node.outputLot ?? "—"}`
                    : record.header?.materialReference || "—");
                const quantityLine =
                  entry.node.quantity !== null
                    ? `${currency(entry.node.quantity)} ${entry.node.unit ?? ""}`.trim()
                    : "—";
                const noteLine = entry.node.certificationNote || entry.draft.notes || entry.node.branchLabel || "";
                const isFocal = Boolean(entry.node.directSupplier);

                return (
                  <article
                    key={entry.node.id}
                    className={`absolute flex flex-col rounded-lg bg-white p-3.5 shadow-[0_2px_8px_rgba(15,23,42,0.06)] ${
                      isFocal ? "border-2 border-[#1e3a5f]" : "border border-[#e2e5ea]"
                    }`}
                    style={{ left: pos.x, top: pos.y, width: CARD_WIDTH, height: CARD_HEIGHT }}
                  >
                    <div className="flex items-start gap-2.5">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-[#f1f3f5] text-[11px] font-bold text-[#4b5563]">
                        {initials(entry.node.supplier ?? entry.node.role ?? "NA")}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="line-clamp-2 text-[12px] font-bold leading-4 text-[#111827]">
                          {entry.node.supplier ?? "Unnamed supplier"}
                        </p>
                      </div>
                    </div>

                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <span className="max-w-full truncate rounded bg-[#f3f4f6] px-2 py-0.5 text-[10px] font-medium text-[#4b5563]">
                        {processLabel}
                      </span>
                      {entry.node.missingDocumentCount === 0 && (
                        <span
                          title="Documents verified"
                          className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-[#eef7f0] text-[#2e7d32]"
                        >
                          <Check size={10} strokeWidth={2.5} />
                        </span>
                      )}
                    </div>

                    <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-[#4b5563]">
                      <CountryFlag country={entry.node.country} />
                      <span className="truncate">{entry.node.country || "Location not documented"}</span>
                    </div>

                    <div className="mt-auto border-t border-[#eef0f3] pt-2 text-[10.5px] leading-4">
                      <p className="truncate text-[#4b5563]" title={materialLine}>
                        {materialLine}
                      </p>
                      <p className="truncate font-semibold text-[#1f2937]">{quantityLine}</p>
                      {noteLine ? (
                        <p className="truncate text-[#6b7280]" title={noteLine}>
                          {noteLine}
                        </p>
                      ) : null}
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        )}

        {/* [ADDED | 2026-12-02 13:18 | Author: Nafiis Abyan] - Floating zoom & pan-lock controls di kiri bawah */}
        {mapped.length > 0 && (
          <div
            className="absolute bottom-5 left-5 z-10 flex flex-col overflow-hidden rounded-lg border border-[#e5e7eb] bg-white shadow-sm"
            onPointerDown={(event) => event.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => changeZoom(ZOOM_STEP)}
              aria-label="Zoom in"
              title={`Zoom in (${Math.round(zoom * 100)}%)`}
              className="flex h-8 w-8 items-center justify-center border-b border-[#f1f5f9] text-[#374151] transition hover:bg-[#f3f4f6]"
            >
              <Plus size={14} />
            </button>
            <button
              type="button"
              onClick={() => changeZoom(-ZOOM_STEP)}
              aria-label="Zoom out"
              title={`Zoom out (${Math.round(zoom * 100)}%)`}
              className="flex h-8 w-8 items-center justify-center border-b border-[#f1f5f9] text-[#374151] transition hover:bg-[#f3f4f6]"
            >
              <Minus size={14} />
            </button>
            <button
              type="button"
              onClick={applyFit}
              aria-label="Fit to view"
              title="Fit to view"
              className="flex h-8 w-8 items-center justify-center border-b border-[#f1f5f9] text-[#374151] transition hover:bg-[#f3f4f6]"
            >
              <Maximize2 size={13} />
            </button>
            <button
              type="button"
              onClick={() => setLocked((prev) => !prev)}
              aria-label={locked ? "Unlock pan" : "Lock pan"}
              title={locked ? "Unlock canvas" : "Lock canvas"}
              className={`flex h-8 w-8 items-center justify-center transition ${
                locked ? "bg-[#eef2ff] text-[#1e3a5f]" : "text-[#374151] hover:bg-[#f3f4f6]"
              }`}
            >
              {locked ? <Lock size={13} /> : <Unlock size={13} />}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
