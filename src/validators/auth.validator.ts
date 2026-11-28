import { body } from "express-validator";

export const signupRules = [
  body("email")
    .isString().withMessage("이메일을 입력해 주세요.").bail()
    .trim()
    .isEmail().withMessage("올바른 이메일을 입력해 주세요.").bail()
    .toLowerCase(),
  body("password")
    .isString().withMessage("비밀번호를 입력해 주세요.").bail()
    .isLength({ min: 8, max: 72 }).withMessage("비밀번호는 8~72자여야 합니다.").bail()
    .isByteLength({ max: 72 }).withMessage("비밀번호는 UTF-8 기준 72바이트 이하여야 합니다."),
  body("name")
    .isString().withMessage("이름을 입력해 주세요.").bail()
    .trim()
    .isLength({ min: 1, max: 30 }).withMessage("이름은 1~30자여야 합니다."),
];

export const loginRules = [
  body("email")
    .isString().withMessage("이메일을 입력해 주세요.").bail()
    .trim()
    .notEmpty().withMessage("이메일을 입력해 주세요.").bail()
    .toLowerCase(),
  body("password")
    .isString().withMessage("비밀번호를 입력해 주세요.").bail()
    .notEmpty().withMessage("비밀번호를 입력해 주세요."),
];
