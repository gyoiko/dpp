import { getCadPool } from "../db";
import { fetchTraceData } from "../dbService";
import { parseMilRef } from "../milRef";
import { toText } from "../rowValues";
import { fetchFtpProductPhoto } from "./ftpProductPhotoService";

export interface CadProductPhotoResult {
  found: boolean;
  milRef: string;
  keDanHao: string;
  keDanHang: string;
  photoData: string | null;
  uploadedAt: string | null;
  source?: "cad" | "ftp" | null;
}

/**
 * Check product scope/style from T_溯源_主表 to see if it is Yarn Dyed or Piece Dyed/Print.
 */
async function detectProductScope(keDanHao: string, keDanHang: string): Promise<"yarn_dyed" | "other"> {
  try {
    const query = `
      SELECT TOP 1 产品范围, 款式, 产品形态
      FROM [T_溯源_主表]
      WHERE 客单号 = @KeDanHao AND 客单行 = @KeDanHang AND 删除标志 = 0
      ORDER BY ID DESC
    `;
    const rows = await fetchTraceData<Record<string, unknown>>(query, {
      KeDanHao: keDanHao,
      KeDanHang: keDanHang,
    });
    const row = rows[0];
    if (row) {
      const scope = toText(row["产品范围"]) ?? "";
      const style = toText(row["款式"]) ?? "";
      const form = toText(row["产品形态"]) ?? "";
      const text = `${scope} ${style} ${form}`.toLowerCase();

      // If it mentions piece dyed or print
      if (
        text.includes("染色") ||
        text.includes("件染") ||
        text.includes("piece dyed") ||
        text.includes("pd") ||
        text.includes("印花") ||
        text.includes("print")
      ) {
        return "other";
      }

      // Match Yarn Dyed indicators
      if (text.includes("色织") || text.includes("yarn dyed") || text.includes("yd")) {
        return "yarn_dyed";
      }
    }
  } catch (error) {
    console.warn("[productPhotoService] Could not determine product scope from DB:", error);
  }

  return "yarn_dyed";
}

export async function fetchCadProductPhoto(milRef: string): Promise<CadProductPhotoResult> {
  const parts = parseMilRef(milRef);

  // 1. Try FTP first for piece dyed / print products (e.g. b0225101.jpg)
  const ftpResult = await fetchFtpProductPhoto(parts.keDanHao, parts.keDanHang);
  if (ftpResult.found && ftpResult.photoData) {
    return {
      found: true,
      milRef,
      keDanHao: parts.keDanHao,
      keDanHang: parts.keDanHang,
      photoData: ftpResult.photoData,
      uploadedAt: ftpResult.uploadedAt,
      source: "ftp",
    };
  }

  // 2. Fetch from CAD database cadpic-2010 (Yarn dyed or fallback)
  const pool = await getCadPool();

  const query = `
    SELECT TOP 1
      a.客单号,
      a.第四键,
      a.图形类别,
      a.导入日期,
      a.图形
    FROM dbo.OPIS_T_CAD图片 a WITH (NOLOCK)
    WHERE a.客单号 = @keDanHao
      AND CASE 
            WHEN RIGHT(LEFT(a.第四键,4),1)='0' AND RIGHT(a.第四键,1)='A' THEN SUBSTRING(a.第四键,5,1)
            WHEN RIGHT(LEFT(a.第四键,4),1)='0' AND RIGHT(a.第四键,1)>'A' THEN SUBSTRING(a.第四键,5,2)
            WHEN RIGHT(LEFT(a.第四键,4),1)!='0' AND RIGHT(a.第四键,1)='A' THEN SUBSTRING(a.第四键,4,2)
            WHEN RIGHT(LEFT(a.第四键,4),1)!='0' AND RIGHT(a.第四键,1)>'A' THEN SUBSTRING(a.第四键,4,3)
          END = @keDanHang
      AND a.图形类别 = '布面效果图'
    ORDER BY a.导入日期 DESC
  `;

  const request = pool.request();
  request.input("keDanHao", parts.keDanHao);
  request.input("keDanHang", parts.keDanHang);

  let result = await request.query(query);

  // If no match found for specific order line, fallback to latest fabric appearance of that order
  if (!result.recordset || result.recordset.length === 0) {
    const fallbackQuery = `
      SELECT TOP 1
        a.客单号,
        a.第四键,
        a.图形类别,
        a.导入日期,
        a.图形
      FROM dbo.OPIS_T_CAD图片 a WITH (NOLOCK)
      WHERE a.客单号 = @keDanHao
        AND a.图形类别 = '布面效果图'
      ORDER BY a.导入日期 DESC
    `;
    const fallbackReq = pool.request();
    fallbackReq.input("keDanHao", parts.keDanHao);
    result = await fallbackReq.query(fallbackQuery);
  }

  const row = result.recordset?.[0];

  if (!row || !row.图形) {
    return {
      found: false,
      milRef,
      keDanHao: parts.keDanHao,
      keDanHang: parts.keDanHang,
      photoData: null,
      uploadedAt: null,
      source: null,
    };
  }

  const imageBuffer = Buffer.isBuffer(row.图形) ? row.图形 : Buffer.from(row.图形);
  const base64 = imageBuffer.toString("base64");
  const photoData = `data:image/jpeg;base64,${base64}`;

  return {
    found: true,
    milRef,
    keDanHao: parts.keDanHao,
    keDanHang: parts.keDanHang,
    photoData,
    uploadedAt: row.导入日期 ? new Date(row.导入日期).toISOString() : null,
    source: "cad",
  };
}
