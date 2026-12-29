import { Router } from "express";
import { branchesController } from "../controllers/authController.js";

const router = Router();

// Public list of active branches for the homepage selector
router.get("/", branchesController);

export default router;
