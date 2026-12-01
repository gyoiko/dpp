import { and, desc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { serialiseCompositionNotes } from "@/data/compositionNotes";
import { serialiseVisibleCertifications } from "@/data/certifications";
import { dppPages, traceabilityNodeMappings } from "@/db/schema";
import type { DppPage, DppPageStatus } from "@/types/dppPage";
import type { TraceabilityRecord } from "@/types/traceability";
import { evaluateTraceabilityGate, traceabilityGateMessage } from "@/types/traceability";
import { filterAllowedKeDanHao, isProjectAllowed, ProjectAccessError } from "@/lib/auth/projectAccess";
import { requestIsSameOrigin, requireApiSession } from "@/lib/auth/session";
import { downgradePublishedPageIfGateFails } from "@/lib/dpp/publication";

const STATUSES: readonly DppPageStatus[] = ["draft", "published"];
const MAX_PHOTO_DATA_LENGTH = 1_500_000;
const PHOTO_DATA_PATTERN = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function parseMilRefValue(value: string) {
  const raw = value.trim();

  if (!raw) {
    return null;
  }

  const segments = raw.split("-");
  const keDanHao = (segments[0] ?? "").trim();
  const keDanHang = ((segments[1] ?? "").trim() || "1").trim();
  const shipmentSerial = segments.length > 2 ? segments.slice(2).join("-").trim() || null : null;

  if (!/^[A-Za-z0-9_]+$/.test(keDanHao) || !/^\d+$/.test(keDanHang)) {
    return null;
  }

  if (shipmentSerial && !/^[A-Za-z0-9_]+$/.test(shipmentSerial)) {
    return null;
  }

  return {
    keDanHao,
    keDanHang,
    shipmentSerial,
    milRef: shipmentSerial ? `${keDanHao}-${keDanHang}-${shipmentSerial}` : `${keDanHao}-${keDanHang}`,
  };
}

function toRouteErrorMessage(error: unknown) {
  if (error instanceof ProjectAccessError) {
    return error.message;
  }

  const message = error instanceof Error ? error.message : "Unexpected error";
  const detail = error instanceof Error && error.cause instanceof Error ? error.cause.message : "";
  const combined = `${message}\n${detail}`;

  if (combined.includes("no such table")) {
    return "Tabel halaman DPP belum ada. Jalankan `npm run db:generate` lalu apply migrasi D1 lokal.";
  }

  if (combined.includes("binding") && combined.includes("unavailable")) {
    return "D1 binding `DB` belum aktif. Set `\"d1\": \"DB\"` di .openai/hosting.json lalu restart dev server.";
  }

  return detail ? `${message}\n${detail}` : message;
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
      const parsed = parseMilRefValue(milRef);

      if (!parsed) {
        return Response.json({ error: "milRef must be KeDanHao-KeDanHang, e.g. B02345-1" }, { status: 400 });
      }

      if (!(await isProjectAllowed(session, parsed.keDanHao))) {
        return Response.json({ error: "You do not have access to this project." }, { status: 403 });
      }

      const [page] = await db.select().from(dppPages).where(eq(dppPages.milRef, parsed.milRef)).limit(1);

      if (!page) {
        return Response.json({ page: null });
      }

      const checkedPage = await downgradePublishedPageIfGateFails(page);
      return Response.json({ page: checkedPage });
    }

    const pages = await db
      .select({
        id: dppPages.id,
        milRef: dppPages.milRef,
        keDanHao: dppPages.keDanHao,
        keDanHang: dppPages.keDanHang,
        title: dppPages.title,
        intro: dppPages.intro,
        status: dppPages.status,
        publishedAt: dppPages.publishedAt,
        createdAt: dppPages.createdAt,
        updatedAt: dppPages.updatedAt,
      })
      .from(dppPages)
      .orderBy(desc(dppPages.updatedAt))
      .limit(200);
    const allowed = await filterAllowedKeDanHao(
      session,
      pages.map((page) => page.keDanHao),
    );

    return Response.json({ pages: pages.filter((page) => allowed.has(page.keDanHao)) });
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
    const parsed = parseMilRefValue(text(payload.milRef));
    const status = payload.status ?? "draft";
    const title = text(payload.title);
    const intro = text(payload.intro);
    const styleName = text(payload.styleName) || null;
    const photoData = text(payload.photoData) || null;
    let customFields: string | null = null;
    if (payload.customFields) {
      customFields = typeof payload.customFields === "string" 
        ? payload.customFields.trim() 
        : JSON.stringify(payload.customFields);
    }
    let compositionNotes: string | null;
    let visibleCertifications: string | null;

    try {
      compositionNotes = serialiseCompositionNotes(payload.compositionNotes);
    } catch (compositionError) {
      return Response.json(
        { error: compositionError instanceof Error ? compositionError.message : "Invalid composition notes." },
        { status: 400 },
      );
    }

    try {
      visibleCertifications = serialiseVisibleCertifications(payload.visibleCertifications);
    } catch (certificationError) {
      return Response.json(
        {
          error:
            certificationError instanceof Error
              ? certificationError.message
              : "Invalid visible certifications.",
        },
        { status: 400 },
      );
    }

    if (!parsed) {
      return Response.json({ error: "milRef must be KeDanHao-KeDanHang, e.g. B02345-1" }, { status: 400 });
    }

    if (!(await isProjectAllowed(session, parsed.keDanHao))) {
      return Response.json({ error: "You do not have access to this project." }, { status: 403 });
    }

    if (photoData && !PHOTO_DATA_PATTERN.test(photoData)) {
      return Response.json(
        { error: "photoData must be a PNG, JPEG, or WebP image data URL." },
        { status: 400 },
      );
    }

    if (photoData && photoData.length > MAX_PHOTO_DATA_LENGTH) {
      return Response.json(
        { error: "photoData is too large. Compress the product photo before uploading." },
        { status: 400 },
      );
    }

    if (!STATUSES.includes(status as DppPageStatus)) {
      return Response.json({ error: `status must be one of: ${STATUSES.join(", ")}` }, { status: 400 });
    }

    const now = new Date().toISOString();
    const db = await getDb();

    if (status === "published") {
      const apiBase = (process.env.DPP_API_BASE_URL ?? "http://localhost:4000").replace(/\/$/, "");
      let traceabilityResponse: Response;

      try {
        traceabilityResponse = await fetch(
          `${apiBase}/api/dpp/traceability/${encodeURIComponent(parsed.milRef)}`,
          { cache: "no-store" },
        );
      } catch {
        return Response.json(
          { error: "Cannot verify traceability data. Make sure the ERP API is running." },
          { status: 502 },
        );
      }

      if (traceabilityResponse.status === 404) {
        return Response.json(
          { error: `Cannot publish: no traceability data found for ${parsed.milRef} in the DPP database.` },
          { status: 400 },
        );
      }

      if (!traceabilityResponse.ok) {
        return Response.json(
          { error: "Cannot verify traceability data from the ERP API." },
          { status: 502 },
        );
      }

      const traceabilityRecord = (await traceabilityResponse.json()) as TraceabilityRecord;
      const gate = evaluateTraceabilityGate(traceabilityRecord);

      if (!gate.allowed) {
        return Response.json({ error: traceabilityGateMessage(gate) }, { status: 400 });
      }

      const mappedNodes = await db
        .select()
        .from(traceabilityNodeMappings)
        .where(
          and(
            eq(traceabilityNodeMappings.keDanHao, parsed.keDanHao),
            eq(traceabilityNodeMappings.keDanHang, parsed.keDanHang),
          ),
        )
        .limit(1);

      if (mappedNodes.length === 0) {
        return Response.json(
          { error: "Cannot publish: confirm at least one journey node mapping first (Map DPP Journey)." },
          { status: 400 },
        );
      }
    }

    const [page] = await db
      .insert(dppPages)
      .values({
        milRef: parsed.milRef,
        keDanHao: parsed.keDanHao,
        keDanHang: parsed.keDanHang,
        title: title || parsed.milRef,
        intro,
        styleName,
        photoData,
        customFields,
        compositionNotes,
        visibleCertifications,
        status: status as DppPageStatus,
        publishedAt: status === "published" ? now : null,
      })
      .onConflictDoUpdate({
        target: dppPages.milRef,
        set: {
          title: title || parsed.milRef,
          intro,
          styleName,
          photoData,
          customFields,
          compositionNotes,
          visibleCertifications,
          status: status as DppPageStatus,
          publishedAt: status === "published" ? now : null,
          updatedAt: now,
        },
      })
      .returning();

    return Response.json({ page: page as DppPage }, { status: 201 });
  } catch (error) {
    const status = error instanceof ProjectAccessError ? 502 : 500;
    return Response.json({ error: toRouteErrorMessage(error) }, { status });
  }
}
