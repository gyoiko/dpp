import { getCadPool } from "../db";
import { parseMilRef } from "../milRef";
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

export type ProductPhotoSource = "db" | "ftp";

export async function fetchCadProductPhoto(
  milRef: string,
  source: ProductPhotoSource,
): Promise<CadProductPhotoResult> {
  const parts = parseMilRef(milRef);

  if (source === "ftp") {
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

  // Fetch from CAD database cadpic-2010 (matches PKLfops "Inspect CAD Images")
  const pool = await getCadPool();

  const patternPadded = parts.keDanHang.length === 1 ? `0${parts.keDanHang}` : parts.keDanHang;
  const millRef1 = parts.keDanHao;
  const millRef2 = parts.keDanHao.slice(1);

  const query = `
    SELECT TOP 1
      a.客单号,
      a.第四键,
      a.图形类别,
      a.导入日期,
      a.图形
    FROM dbo.OPIS_T_CAD图片 a WITH (NOLOCK)
    WHERE (a.客单号 = @MillRef1 OR a.客单号 = @MillRef2)
      AND (a.第四键 LIKE @PattLike1
        OR a.第四键 LIKE @PattLike2
        OR a.第四键 = @Patt1
        OR a.第四键 = @Patt2)
      AND a.图形类别 = '布面效果图'
    ORDER BY a.页数, a.导入日期 DESC
  `;

  const request = pool.request();
  request.input("MillRef1", millRef1);
  request.input("MillRef2", millRef2);
  request.input("PattLike1", `%${patternPadded}%`);
  request.input("PattLike2", `%${patternPadded}A%`);
  request.input("Patt1", patternPadded);
  request.input("Patt2", `-${patternPadded}`);

  const result = await request.query(query);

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
