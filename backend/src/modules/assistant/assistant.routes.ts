import { Router } from "express";
import { z } from "zod";
import prisma from "../../lib/prisma.js";
import { AppError } from "../../middleware/errorHandler.js";
import { readAccess, writeAccess } from "../commerce/commerce.http.js";
import { aiConfig } from "./assistant.config.js";
import { respond } from "./assistant.provider.js";

const id = z.uuid();
const historyQuery = z.strictObject({ before: id.optional() });
const question = z.strictObject({ content: z.string().trim().min(1).max(4000) });
const active = new Set<string>();
export function createAssistantRouter() {
  const router = Router();
  const path = "/:businessId/assistant";
  router.get(path + "/conversations", ...readAccess("viewAssistant"), async (req, res) => {
    const { before } = historyQuery.parse(req.query);
    const where = { businessId: req.businessAccess!.id, userId: req.businessAccess!.userId };
    if (before && !await prisma.aiConversation.findFirst({ where: { ...where, id: before }, select: { id: true } }))
      throw new AppError("Conversation not found", 404);
    const rows = await prisma.aiConversation.findMany({ where,
      select: { id: true, title: true, updatedAt: true }, orderBy: [{ updatedAt: "desc" }, { id: "desc" }], take: 51,
      ...(before ? { cursor: { id: before }, skip: 1 } : {}) });
    res.json({ success: true, data: rows.slice(0, 50), nextCursor: rows.length > 50 ? rows[49]!.id : null });
  });
  router.post(path + "/conversations", ...writeAccess("viewAssistant"), async (req, res) => {
    if (!aiConfig.AI_ENABLED) throw new AppError("Assistant is disabled.", 503);
    z.strictObject({}).parse(req.body);
    const row = await prisma.aiConversation.create({ data: { businessId: req.businessAccess!.id, userId: req.businessAccess!.userId, title: "New conversation" },
      select: { id: true, title: true, updatedAt: true } });
    res.status(201).json({ success: true, data: row });
  });
  router.get(path + "/conversations/:conversationId", ...readAccess("viewAssistant"), async (req, res) => {
    const row = await prisma.aiConversation.findFirst({ where: { id: id.parse(req.params.conversationId), businessId: req.businessAccess!.id,
      userId: req.businessAccess!.userId } });
    if (!row) throw new AppError("Conversation not found", 404);
    const { before } = historyQuery.parse(req.query);
    if (before && !await prisma.aiMessage.findFirst({ where: { id: before, conversationId: row.id }, select: { id: true } })) {
      throw new AppError("Message not found", 404);
    }
    const messages = await prisma.aiMessage.findMany({ where: { conversationId: row.id },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 41,
      ...(before ? { cursor: { id: before }, skip: 1 } : {}),
    });
    res.json({ success: true, data: { ...row, messages: messages.slice(0, 40).reverse(),
      nextCursor: messages.length > 40 ? messages[39]!.id : null } });
  });
  router.delete(path + "/conversations/:conversationId", ...writeAccess("viewAssistant"), async (req, res) => {
    const result = await prisma.aiConversation.deleteMany({ where: { id: id.parse(req.params.conversationId),
      businessId: req.businessAccess!.id, userId: req.businessAccess!.userId } });
    if (!result.count) throw new AppError("Conversation not found", 404);
    res.status(204).end();
  });
  router.post(path + "/conversations/:conversationId/messages", ...writeAccess("viewAssistant"), async (req, res) => {
    if (!aiConfig.AI_ENABLED) throw new AppError("Assistant is disabled.", 503);
    const { content } = question.parse(req.body);
    const conversationId = id.parse(req.params.conversationId);
    const businessId = req.businessAccess!.id;
    const userId = req.businessAccess!.userId;
    if (active.has(conversationId)) throw new AppError("Conversation is busy.", 409);
    active.add(conversationId);
    try {
      const conversation = await prisma.aiConversation.findFirst({ where: { id: conversationId, businessId, userId } });
      if (!conversation) throw new AppError("Conversation not found", 404);
      const prior = await prisma.aiMessage.findMany({ where: { conversationId }, orderBy: { createdAt: "desc" }, take: aiConfig.AI_MAX_HISTORY_MESSAGES });
      const result = await respond([...prior.reverse(), { role: "user", content }], businessId, userId);
      const messages = await prisma.$transaction(async tx => {
        const stillThere = await tx.aiConversation.findFirst({ where: { id: conversationId, businessId, userId } });
        if (!stillThere) throw new AppError("Conversation not found", 404);
        const userMessage = await tx.aiMessage.create({ data: { conversationId, role: "user", content } });
        const reply = await tx.aiMessage.create({ data: { conversationId, role: "assistant", content: result.text } });
        await tx.aiConversation.update({ where: { id: conversationId }, data: { title: conversation.title === "New conversation" ? content.slice(0, 80) : undefined } });
        return { userMessage, reply };
      });
      res.json({ success: true, data: { ...messages, sources: result.sources } });
    } finally { active.delete(conversationId); }
  });
  return router;
}
