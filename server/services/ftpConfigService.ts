import { getGtiPool } from "../db";
import { decryptGtiPassword } from "../gtiPassword";

export interface FtpConnectionConfig {
  host: string;
  port: number;
  user: string;
  password: string;
  secure: boolean;
}

// In-memory cache for FTP credentials with 5 minutes TTL
let cachedConfig: FtpConnectionConfig | null = null;
let cacheExpiry: number = 0;

export async function getFtpConfig(): Promise<FtpConnectionConfig> {
  const now = Date.now();
  if (cachedConfig && now < cacheExpiry) {
    return cachedConfig;
  }

  try {
    const pool = await getGtiPool();
    // Match the row for 'cad image' or username 'itdev'
    const result = await pool.request().query<Record<string, unknown>>(`
      SELECT TOP 1 *
      FROM [dbo].[T_系统_FTP连接]
      WHERE [用户名] = 'itdev' OR [FTP名称] LIKE '%cad%'
      ORDER BY 1 DESC
    `);

    const row = result.recordset?.[0];
    if (row) {
      const host = String(row["服务器"] ?? row["主机"] ?? row["Host"] ?? "10.62.2.62").trim();
      const port = Number(row["端口号"] ?? row["端口"] ?? row["Port"] ?? 21) || 21;
      const user = String(row["用户名"] ?? row["User"] ?? "itdev").trim();
      const rawPassword = String(row["密码"] ?? row["Password"] ?? "").trim();
      
      // Decrypt password if it is DES hex encrypted in ERP database
      const password = decryptGtiPassword(rawPassword) || "GTIDevAdmin!23";

      cachedConfig = {
        host: host || "10.62.2.62",
        port,
        user: user || "itdev",
        password,
        secure: false,
      };
      cacheExpiry = now + 5 * 60 * 1000;
      return cachedConfig;
    }
  } catch (error) {
    console.warn("[ftpConfig] Failed to fetch FTP credentials from DB, falling back to system defaults:", error);
  }

  // Fallback defaults if DB connection is unavailable
  return {
    host: "10.62.2.62",
    port: 21,
    user: "itdev",
    password: "GTIDevAdmin!23",
    secure: false,
  };
}
