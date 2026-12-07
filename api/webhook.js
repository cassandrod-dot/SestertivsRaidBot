
import { Bot, webhookCallback } from "grammy";

const token = process.env.BOT_TOKEN;

if (!token) {
  throw new Error("BOT_TOKEN is not configured");
}

const bot = new Bot(token);

bot.command("start", async (ctx) => {
  await ctx.reply(
    "🏛️ SESTERTIVS RAID BOT\n\n" +
    "Welcome, Legionary!\n\n" +
    "This bot coordinates voluntary community raids.\n\n" +
    "Use /raid followed by the link to an X post."
  );
});

bot.command("raid", async (ctx) => {
  const url = ctx.match.trim();

  if (!/^https:\/\/(www\.)?(x\.com|twitter\.com)\/.+/i.test(url)) {
    await ctx.reply(
      "Please use this format:\n\n" +
      "/raid https://x.com/username/status/123456"
    );
    return;
  }

  await ctx.reply(
    "🏛️ A NEW CALL TO THE LEGION!\n\n" +
    "Those who wish to participate can support this post by reposting and commenting.\n\n" +
    "Every contribution is voluntary. Every Legionary makes a difference.\n\n" +
    "⚔️ ONE VISION. ONE COMMUNITY. ONE LEGION.",
    {
      reply_markup: {
        inline_keyboard: [
          [{ text: "⚔️ OPEN POST ON X", url }]
        ]
      }
    }
  );
});

bot.catch((err) => {
  console.error("Telegram error:", err);
});

export default webhookCallback(bot, "https");
