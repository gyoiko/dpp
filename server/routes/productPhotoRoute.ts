import { Router } from "express";
import { MilRefError } from "../milRef";
import { fetchCadProductPhoto } from "../services/productPhotoService";

const productPhotoRouter = Router();

productPhotoRouter.get("/dpp/cad-photo/:milRef", async (request, response) => {
  const milRef = request.params.milRef ?? "";
  const source = String(request.query.source ?? "").trim().toLowerCase();

  if (source !== "db" && source !== "ftp") {
    response.status(400).json({ error: "source must be 'db' or 'ftp'", found: false });
    return;
  }

  try {
    const result = await fetchCadProductPhoto(milRef, source);
    response.json(result);
  } catch (error) {
    if (error instanceof MilRefError) {
      response.status(400).json({ error: error.message, found: false });
      return;
    }

    console.error("[productPhoto] failed to fetch CAD product photo", error);
    response.status(502).json({ error: "Failed to fetch CAD product photo", found: false });
  }
});

export default productPhotoRouter;
