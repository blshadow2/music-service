import { Router } from "express";
import { signup, login, logout, me } from "../controllers/auth.controller.js";
import { requireAuth } from "../middlewares/requireAuth.js";
import { validate } from "../middlewares/validate.js";
import { signupRules, loginRules } from "../validators/auth.validator.js";

export const authRouter = Router();

authRouter.post("/signup", signupRules, validate, signup);
authRouter.post("/login", loginRules, validate, login);
authRouter.post("/logout", requireAuth, logout);
authRouter.get("/me", requireAuth, me);
