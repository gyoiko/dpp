import * as net from "node:net";
import { getFtpConfig } from "./ftpConfigService";

export interface FtpPhotoResult {
  found: boolean;
  fileName: string | null;
  photoData: string | null;
  uploadedAt: string | null;
}

// In-memory cache for downloaded photos to prevent repeated FTP network calls
const photoCache = new Map<string, { photoData: string; fileName: string; timestamp: number }>();
const CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes cache

/**
 * Checks and downloads the file using a SINGLE FTP session:
 * 1. Connect and login once.
 * 2. Rapidly check candidate files via FTP 'SIZE <filename>' command (~50ms per check).
 * 3. As soon as a match is found, open PASV data channel and download that exact file.
 * 4. Close connection immediately.
 */
function downloadFileInSingleSession(
  host: string,
  port: number,
  user: string,
  pass: string,
  candidates: string[]
): Promise<{ found: boolean; fileName: string | null; buffer: Buffer | null }> {
  return new Promise((resolve) => {
    const controlSocket = new net.Socket();
    let dataSocket: net.Socket | null = null;
    const chunks: Buffer[] = [];
    let finished = false;
    let candidateIndex = 0;
    let matchedFile: string | null = null;
    let isTransferring = false;

    const cleanup = (found: boolean, fileName: string | null, buf: Buffer | null) => {
      if (finished) return;
      finished = true;
      try {
        if (dataSocket) dataSocket.destroy();
        controlSocket.write("QUIT\r\n");
        controlSocket.destroy();
      } catch {
        // ignore
      }
      resolve({ found, fileName, buffer: buf });
    };

    controlSocket.setTimeout(8000);
    controlSocket.on("timeout", () => cleanup(false, null, null));
    controlSocket.on("error", () => cleanup(false, null, null));

    controlSocket.connect(port, host, () => {
      // connected, wait for greeting 220
    });

    const checkNextCandidate = () => {
      if (candidateIndex >= candidates.length) {
        cleanup(false, null, null);
        return;
      }
      const fileToCheck = candidates[candidateIndex];
      candidateIndex += 1;
      controlSocket.write(`SIZE ${fileToCheck}\r\n`);
    };

    controlSocket.on("data", (buf) => {
      const text = buf.toString();

      if (text.startsWith("220")) {
        controlSocket.write(`USER ${user}\r\n`);
      } else if (text.startsWith("331")) {
        controlSocket.write(`PASS ${pass}\r\n`);
      } else if (text.startsWith("230")) {
        // Logged in successfully, set binary type
        controlSocket.write("TYPE I\r\n");
      } else if (text.startsWith("200")) {
        // Binary mode ready, start checking candidates with SIZE command
        checkNextCandidate();
      } else if (text.startsWith("213")) {
        // File exists! (213 <size>)
        matchedFile = candidates[candidateIndex - 1];
        // Enter passive mode to download this file
        controlSocket.write("PASV\r\n");
      } else if (text.startsWith("550")) {
        // File does not exist, check next candidate immediately
        checkNextCandidate();
      } else if (text.startsWith("227")) {
        // Passive mode response: (h1,h2,h3,h4,p1,p2)
        const match = text.match(/\((\d+),(\d+),(\d+),(\d+),(\d+),(\d+)\)/);
        if (!match || !matchedFile) {
          return cleanup(false, null, null);
        }
        const dataIp = match.slice(1, 5).join(".");
        const dataPort = parseInt(match[5], 10) * 256 + parseInt(match[6], 10);

        dataSocket = new net.Socket();
        dataSocket.setTimeout(8000);
        dataSocket.on("timeout", () => cleanup(false, null, null));
        dataSocket.on("error", () => cleanup(false, null, null));

        dataSocket.connect(dataPort, dataIp, () => {
          controlSocket.write(`RETR ${matchedFile}\r\n`);
        });

        dataSocket.on("data", (chunk) => {
          chunks.push(chunk);
        });

        dataSocket.on("close", () => {
          if (isTransferring || chunks.length > 0) {
            cleanup(true, matchedFile, Buffer.concat(chunks));
          }
        });
      } else if (text.startsWith("150")) {
        // 150 Opening BINARY mode data connection
        isTransferring = true;
      } else if (text.startsWith("226")) {
        // 226 Transfer complete
        isTransferring = true;
        cleanup(true, matchedFile, Buffer.concat(chunks));
      }
    });
  });
}

export async function fetchFtpProductPhoto(keDanHao: string, keDanHang: string): Promise<FtpPhotoResult> {
  const cacheKey = `${keDanHao.trim().toUpperCase()}_${keDanHang.trim()}`;
  const cached = photoCache.get(cacheKey);

  if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
    return {
      found: true,
      fileName: cached.fileName,
      photoData: cached.photoData,
      uploadedAt: new Date(cached.timestamp).toISOString(),
    };
  }

  const ftpConfig = await getFtpConfig();
  const linePadded = keDanHang.padStart(2, "0");
  const base = `${keDanHao.trim()}${linePadded}`;

  // Prioritize lowercase (e.g. b0225101.jpg) then variations
  const candidates = [
    `${base.toLowerCase()}.jpg`,
    `${base.toLowerCase()}_1.jpg`,
    `${base.toLowerCase()}_2.jpg`,
    `${base.toLowerCase()}_3.jpg`,
    `${base.toUpperCase()}.jpg`,
    `${base.toUpperCase()}_1.jpg`,
    `${base.toUpperCase()}_2.jpg`,
    `${base.toUpperCase()}_3.jpg`,
    `${base.toLowerCase()}.png`,
    `${base.toUpperCase()}.png`,
  ];

  const { found, fileName, buffer } = await downloadFileInSingleSession(
    ftpConfig.host,
    ftpConfig.port,
    ftpConfig.user,
    ftpConfig.password,
    candidates
  );

  if (found && fileName && buffer && buffer.length > 0) {
    const lower = fileName.toLowerCase();
    const mime = lower.endsWith(".png")
      ? "image/png"
      : lower.endsWith(".webp")
      ? "image/webp"
      : "image/jpeg";

    const photoData = `data:${mime};base64,${buffer.toString("base64")}`;

    // Cache the downloaded photo
    photoCache.set(cacheKey, {
      photoData,
      fileName,
      timestamp: Date.now(),
    });

    return {
      found: true,
      fileName,
      photoData,
      uploadedAt: new Date().toISOString(),
    };
  }

  return { found: false, fileName: null, photoData: null, uploadedAt: null };
}
