export interface TraceabilityHeader {
  millNo: string | null;
  orderLine: string | null;
  buyer: string | null;
  buyerPo: string | null;
  style: string | null;
  scope: string | null;
  status: string | null;
  gtiOrderNo: string | null;
  materialReference: string | null;
  productForm: string | null;
  customerArticle: string | null;
  shipmentSerial: string | null;
}

export interface TraceabilityOption {
  mainId: number;
  keDanHao: string;
  keDanHang: string;
  buyerPo: string | null;
  shipmentSerial: string | null;
  customerArticle: string | null;
  status: string | null;
}

export interface TraceabilityFibre {
  seqNo: number | null;
  fibreType: string | null;
  percentage: number | null;
  sourceLot: string | null;
}

export interface TraceabilityNode {
  id: number;
  seqNo: number | null;
  role: string | null;
  roleDescription: string | null;
  supplier: string | null;
  country: string | null;
  branchLabel: string | null;
  processDescription: string | null;
  certificationNote: string | null;
  inputLot: string | null;
  outputLot: string | null;
  quantity: number | null;
  unit: string | null;
  directSupplier: boolean | null;
  upstreamSeqNo: string | null;
  upstreamSeqNos: number[];
  documentCount?: number | null;
  missingDocumentCount?: number | null;
  // [ADDED | 2026-12-01 09:23 | Author: nafiis] - Daftar tipe dokumen wajib yang belum di-upload per node
  missingDocuments?: string[] | null;
}

export interface TraceabilityDocument {
  id: number;
  nodeId: number | null;
  nodeSeqNo: number | null;
  documentType: string | null;
  typeDescription: string | null;
  documentNo: string | null;
  reference: string | null;
  issueDate: string | null;
  validUntil: string | null;
  issuer: string | null;
  fileName: string | null;
  reviewStatus: string | null;
  reviewNote: string | null;
  reviewedBy: string | null;
  reviewTime: string | null;
}

// [MODIFIED | 2026-12-02 13:53 | Author: Nafiis Abyan] - Tambah stage vendor agar ke-11 role ERP ter-cover
export const DPP_STAGES = [
  "farm",
  "ginner",
  "trader",
  "spinner",
  "yarn_trader",
  "fabric",
  "dyeing",
  "garment",
  "vendor",
  "customer",
  "other",
] as const;

export type DppStage = (typeof DPP_STAGES)[number];

export const DPP_STAGE_LABELS: Record<DppStage, string> = {
  farm: "Farmer / Grower",
  ginner: "Ginner",
  trader: "Cotton Trader",
  spinner: "Spinner / Yarn Manufacturer",
  yarn_trader: "Yarn Trader / Intermediary",
  fabric: "Weaver / Knitter",
  dyeing: "Dyeing & Finishing",
  garment: "Garment Manufacturer",
  vendor: "Vendor",
  customer: "Customer",
  other: "Other",
};

export interface TraceabilityNodeMapping {
  id: number;
  mappingKey: string;
  keDanHao: string;
  keDanHang: string;
  nodeId: number;
  nodeSeqNo: number | null;
  stage: DppStage;
  process: string;
  notes: string;
  reviewedBy: string;
  createdAt: string;
  updatedAt: string;
}

export function traceabilityNodeMappingKey(keDanHao: string, keDanHang: string, nodeId: number): string {
  return [keDanHao, keDanHang, String(nodeId)].join("|");
}

export interface TraceabilityRecord {
  milRef: string;
  keDanHao: string;
  keDanHang: string;
  header: TraceabilityHeader | null;
  fibres: TraceabilityFibre[];
  nodes: TraceabilityNode[];
  documents: TraceabilityDocument[];
}

export interface TraceabilityErrorResponse {
  error: string;
}

export const SUBMITTED_STATUS = "Submitted";

export function isTraceabilitySubmitted(record: TraceabilityRecord | null | undefined): boolean {
  const status = (record?.header?.status ?? "").trim();
  return status.toLowerCase() === SUBMITTED_STATUS.toLowerCase();
}

export function countMissingRequiredDocuments(record: TraceabilityRecord | null | undefined): number {
  let total = 0;

  for (const node of record?.nodes ?? []) {
    if ((node.role ?? "").trim().toLowerCase() === "other") {
      continue;
    }

    const missing = node.missingDocumentCount ?? 0;
    if (missing > 0) {
      total += missing;
    }
  }

  return total;
}

export interface TraceabilityGate {
  submitted: boolean;
  documentsComplete: boolean;
  missingDocumentCount: number;
  allowed: boolean;
}

export function evaluateTraceabilityGate(record: TraceabilityRecord | null | undefined): TraceabilityGate {
  const submitted = isTraceabilitySubmitted(record);
  const missingDocumentCount = countMissingRequiredDocuments(record);

  return {
    submitted,
    documentsComplete: missingDocumentCount === 0,
    missingDocumentCount,
    allowed: submitted && missingDocumentCount === 0,
  };
}

export function traceabilityGateMessage(gate: TraceabilityGate): string {
  if (!gate.submitted) {
    return "Lengkapi doc TNT: status MilRef belum Submitted. Semua dokumen wajib harus lengkap dan status harus Submitted sebelum melakukan Map DPP Journey.";
  }

  if (!gate.documentsComplete) {
    return `Lengkapi doc TNT: masih ada ${gate.missingDocumentCount} dokumen wajib yang belum lengkap.`;
  }

  return "";
}
