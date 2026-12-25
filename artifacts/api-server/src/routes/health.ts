import { Router, type IRouter } from "express";
import { HealthCheckResponse } from "@workspace/api-zod";

const router: IRouter = Router();

router.get("/healthz", (_req, res) => {
  const data = HealthCheckResponse.parse({
    status: "ok",
    // Set by pnpm from package.json at startup. CI bumps the version on every
    // deploy and polls this to confirm the new build is running.
    version: process.env.npm_package_version,
  });
  res.json(data);
});

export default router;
