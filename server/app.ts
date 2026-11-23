import cors from "cors";
import express from "express";
import { serverConfig } from "./config";
import { requireApiAuth } from "./auth";
import accessRouter from "./routes/accessRoute";
import authRouter from "./routes/authRoute";
import productPhotoRouter from "./routes/productPhotoRoute";
import supplyChainRouter from "./routes/supplyChainRoute";
import traceabilityRouter from "./routes/traceabilityRoute";

const app = express();

app.use(cors({ origin: serverConfig.corsOrigin === "*" ? true : serverConfig.corsOrigin, credentials: true }));
app.use(express.json());

app.get("/api/health", (_request, response) => {
  response.json({ status: "ok", mode: serverConfig.useMockData ? "mock" : "erp" });
});

app.use("/api", authRouter);
app.use("/api", accessRouter);
app.use("/api/dpp/supply-chain", requireApiAuth);
app.use("/api", supplyChainRouter);
app.use("/api", traceabilityRouter);
app.use("/api", productPhotoRouter);

app.use((_request, response) => {
  response.status(404).json({ error: "Not found" });
});

export default app;
