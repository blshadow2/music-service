import bcrypt from "bcrypt";
import type { RequestHandler } from "express";
import { passport, publicUserFields } from "../config/passport.js";
import { prisma } from "../config/prisma.js";
import { Prisma } from "../generated/prisma/client.js";
import { AppError } from "../utils/AppError.js";

// 검증된 입력으로 가입하고 공개 필드만 201로 반환한다. 이메일 중복은 409로 처리한다.
export const signup: RequestHandler = async (req, res) => {
  const { email, password, name } = req.body;
  const passwordHash = await bcrypt.hash(password, 10);

  try {
    const user = await prisma.user.create({
      data: { email, passwordHash, name },
      select: publicUserFields,
    });
    res.status(201).json({ user });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new AppError(409, "EMAIL_TAKEN", "이미 사용 중인 이메일입니다.");
    }
    throw error;
  }
};

// 자격 증명이 맞으면 새 로그인 세션을 저장하고, 계정이 없거나 비밀번호가 틀리면 401을 반환한다.
export const login: RequestHandler = (req, res, next) => {
  passport.authenticate("local", (error: unknown, user: Express.User | false) => {
    if (error) {
      return next(error);
    }
    if (!user) {
      return next(new AppError(401, "UNAUTHORIZED", "이메일 또는 비밀번호가 올바르지 않습니다."));
    }

    req.logIn(user, (loginError) => {
      if (loginError) {
        return next(loginError);
      }
      res.json({ user });
    });
  })(req, res, next);
};

// 인증된 세션을 폐기하고 쿠키를 지운 뒤 204를 반환한다. 미로그인 요청은 requireAuth에서 401로 거부한다.
export const logout: RequestHandler = (req, res, next) => {
  req.logOut((error) => {
    if (error) {
      return next(error);
    }

    req.session.destroy((destroyError) => {
      if (destroyError) {
        return next(destroyError);
      }
      res.clearCookie("connect.sid", { httpOnly: true, sameSite: "lax" });
      res.status(204).end();
    });
  });
};

// 현재 사용자의 공개 필드를 반환한다. 미로그인 요청은 requireAuth에서 401로 거부한다.
export const me: RequestHandler = (req, res) => {
  res.json({ user: req.user });
};
