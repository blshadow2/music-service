import bcrypt from "bcrypt";
import passport from "passport";
import { Strategy as LocalStrategy } from "passport-local";
import { prisma } from "./prisma.js";

export const publicUserFields = { id: true, email: true, name: true } as const;

passport.use(new LocalStrategy({ usernameField: "email" }, async (email, password, done) => {
  try {
    const user = await prisma.user.findUnique({
      where: { email },
      select: { ...publicUserFields, passwordHash: true },
    });

    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      return done(null, false);
    }

    return done(null, { id: user.id, email: user.email, name: user.name });
  } catch (error) {
    return done(error);
  }
}));

passport.serializeUser((user, done) => done(null, user.id));

passport.deserializeUser<number>(async (id, done) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id },
      select: publicUserFields,
    });
    return done(null, user ?? false);
  } catch (error) {
    return done(error);
  }
});

export { passport };
