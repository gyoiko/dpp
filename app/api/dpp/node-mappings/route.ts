import { and, desc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { traceabilityNodeMappings } from "@/db/schema";
import type { TraceabilityNodeMapping, TraceabilityRecord } from "@/types/traceability";
import {
  DPP_STAGES,
  evaluateTraceabilityGate,
  traceabilityGateMessage,
} from "@/types/traceability";
import { requestIsSameOrigin, requireApiSession } from "@/lib/auth/session";
import { filterAllowedKeDanHao, isProjectAllowed, ProjectAccessError } from "@/lib/auth/projectAccess";

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function isOneOf<T extends string>(value: unknown, options: readonly T[]): value is T {
  return typeof value === "string" && (options as readonly string[]).includes(value);
}

function toRouteErrorMessage(error: unknown) {
  if (error instanceof ProjectAccessError) {
    return error.message;
  }

  const message = error instanceof Error ? error.message : "Unexpected error";
  const detail = error instanceof Error && error.cause instanceof Error ? error.cause.message : "";
  const combined = `${message}\n${detail}`;

  if (combined.includes("no such table")) {
    return "Tabel mapping DPP belum ada. Jalankan `npm run db:generate` lalu apply migrasi D1 lokal.";
  }

  if (combined.includes("binding") && combined.includes("unavailable")) {
    return "D1 binding `DB` belum aktif. Set `\"d1\": \"DB\"` di .openai/hosting.json lalu restart dev server.";
  }

  return message;
}

export async function GET(request: Request) {
  const session = await requireApiSession();

  if (session instanceof Response) {
    return session;
  }

  try {
    const url = new URL(request.url);
    const milRef = text(url.searchParams.get("milRef"));
    const db = await getDb();

    if (milRef) {
      const separator = milRef.indexOf("-");
      const keDanHao = (separator === -1 ? milRef : milRef.slice(0, separator)).trim();
      const keDanHang = (separator === -1 ? "1" : milRef.slice(separator + 1).split("-")[0] || "1").trim();

      if (!keDanHao) {
        return Response.json({ error: "milRef is invalid" }, { status: 400 });
      }

      if (!(await isProjectAllowed(session, keDanHao))) {
        return Response.json({ error: "You do not have access to this project." }, { status: 403 });
      }

      const rows = await db
        .select()
        .from(traceabilityNodeMappings)
        .where(
          and(
            eq(traceabilityNodeMappings.keDanHao, keDanHao),
            eq(traceabilityNodeMappings.keDanHang, keDanHang),
          ),
        )
        .orderBy(desc(traceabilityNodeMappings.updatedAt));

      return Response.json({ mappings: rows });
    }

    const rows = await db
      .select()
      .from(traceabilityNodeMappings)
      .orderBy(desc(traceabilityNodeMappings.updatedAt))
      .limit(200);
    const allowed = await filterAllowedKeDanHao(
      session,
      rows.map((row) => row.keDanHao),
    );

    return Response.json({ mappings: rows.filter((row) => allowed.has(row.keDanHao)) });
  } catch (error) {
    const status = error instanceof ProjectAccessError ? 502 : 500;
    return Response.json({ error: toRouteErrorMessage(error) }, { status });
  }
}

export async function POST(request: Request) {
  if (!requestIsSameOrigin(request)) {
    return Response.json({ error: "Cross-origin request is not allowed." }, { status: 403 });
  }

  const session = await requireApiSession();

  if (session instanceof Response) {
    return session;
  }

  try {
    const payload = (await request.json()) as Record<string, unknown>;

    const keDanHao = text(payload.keDanHao);
    const keDanHang = text(payload.keDanHang);
    const nodeId = Number(payload.nodeId);
    const nodeSeqNo = payload.nodeSeqNo === null || payload.nodeSeqNo === undefined ? null : Number(payload.nodeSeqNo);
    const processLabel = text(payload.process);
    const notes = text(payload.notes);
    const reviewedBy = session.email;
    const stage = payload.stage;

    if (!keDanHao) {
      return Response.json({ error: "keDanHao is required" }, { status: 400 });
    }

    if (!(await isProjectAllowed(session, keDanHao))) {
      return Response.json({ error: "You do not have access to this project." }, { status: 403 });
    }

    if (!/^\d+$/.test(keDanHang)) {
      return Response.json({ error: "keDanHang must be a number" }, { status: 400 });
    }

    if (!Number.isInteger(nodeId) || nodeId <= 0) {
      return Response.json({ error: "nodeId must be a positive integer" }, { status: 400 });
    }

    if (!isOneOf(stage, DPP_STAGES)) {
      return Response.json({ error: `stage must be one of: ${DPP_STAGES.join(", ")}` }, { status: 400 });
    }

    const milRefInput = text(payload.milRef);
    const milRef = milRefInput || `${keDanHao}-${keDanHang}`;
    const [refKeDanHao, refKeDanHang] = milRef.split("-");

    if (refKeDanHao !== keDanHao || (refKeDanHang ?? "1") !== keDanHang) {
      return Response.json({ error: "milRef does not match keDanHao/keDanHang" }, { status: 400 });
    }

    const apiBase = (process.env.DPP_API_BASE_URL ?? "http://localhost:4000").replace(/\/$/, "");
    let gateRecord: TraceabilityRecord | null = null;

    try {
      const traceabilityResponse = await fetch(
        `${apiBase}/api/dpp/traceability/${encodeURIComponent(milRef)}`,
        { cache: "no-store" },
      );

      if (traceabilityResponse.status === 404) {
        return Response.json(
          { error: "Cannot map: no traceability data found for this MilRef." },
          { status: 400 },
        );
      }

      if (!traceabilityResponse.ok) {
        return Response.json({ error: "Cannot verify traceability data from the ERP API." }, { status: 502 });
      }

      gateRecord = (await traceabilityResponse.json()) as TraceabilityRecord;
    } catch {
      return Response.json(
        { error: "Cannot verify traceability data. Make sure the ERP API is running." },
        { status: 502 },
      );
    }

    const gate = evaluateTraceabilityGate(gateRecord);

    if (!gate.allowed) {
      return Response.json({ error: traceabilityGateMessage(gate) }, { status: 400 });
    }

    const mappingKey = [keDanHao, keDanHang, String(nodeId)].join("|");
    const db = await getDb();

    const [mapping] = await db
      .insert(traceabilityNodeMappings)
      .values({
        mappingKey,
        keDanHao,
        keDanHang,
        nodeId,
        nodeSeqNo: Number.isInteger(nodeSeqNo) ? nodeSeqNo : null,
        stage,
        process: processLabel,
        notes,
        status: "mapped",
        reviewedBy,
      })
      .onConflictDoUpdate({
        target: traceabilityNodeMappings.mappingKey,
        set: {
          nodeSeqNo: Number.isInteger(nodeSeqNo) ? nodeSeqNo : null,
          stage,
          process: processLabel,
          notes,
          status: "mapped",
          reviewedBy,
          updatedAt: new Date().toISOString(),
        },
      })
      .returning();

    return Response.json({ mapping: mapping as TraceabilityNodeMapping }, { status: 201 });
  } catch (error) {
    const status = error instanceof ProjectAccessError ? 502 : 500;
    return Response.json({ error: toRouteErrorMessage(error) }, { status });
  }
}
