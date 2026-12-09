import { Router } from "express";
import { listTags } from "../controllers/tags.controller.js";

export const tagsRouter = Router();

tagsRouter.get("/", listTags);
