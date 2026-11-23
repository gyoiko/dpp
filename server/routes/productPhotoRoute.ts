import { Router } from "express";
import { MilRefError } from "../milRef";
import { fetchCadProductPhoto } from "../services/productPhotoService";

const productPhotoRouter = Router();

productPhotoRouter.get("/dpp/cad-photo/:milRef", async (request, response) => {
  const milRef = request.params.milRef ?? "";

  try {
    const result = await fetchCadProductPhoto(milRef);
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
