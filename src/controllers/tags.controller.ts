import type { RequestHandler } from "express";
import { prisma } from "../config/prisma.js";

export const listTags: RequestHandler = async (_req, res) => {
  const tags = await prisma.tag.findMany({
    where: { songTags: { some: {} } },
    orderBy: [{ songTags: { _count: "desc" } }, { name: "asc" }],
    take: 50,
    select: { name: true, _count: { select: { songTags: true } } },
  });
  res.json({ tags: tags.map(({ name, _count }) => ({ name, songCount: _count.songTags })) });
};
