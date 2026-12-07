
import { Bot, webhookCallback } from "grammy";

const token = process.env.BOT_TOKEN;

if (!token) {
  throw new Error("BOT_TOKEN non configurato");
}

const bot = new Bot(token);

bot.command("start", async (ctx) => {
  await ctx.reply(
    "🏛️ SESTERTIVS RAID BOT\n\n" +
    "Sono qui per coordinare le iniziative volontarie della Legione.\n\n" +
    "Usa /raid seguito dal link di un post X."
  );
});

bot.command("raid", async (ctx) => {
  const url = ctx.match.trim();

  if (!/^https:\/\/(www\.)?(x\.com|twitter\.com)\/.+/i.test(url)) {
    await ctx.reply(
      "Utilizzo:\n/raid https://x.com/utente/status/123456"
    );
    return;
  }

  await ctx.reply(
    "🏛️ NUOVA CHIAMATA DELLA LEGIONE\n\n" +
    "Chi desidera può partecipare condividendo e commentando questo post.\n\n" +
    "La partecipazione è libera e volontaria.",
    {
      reply_markup: {
        inline_keyboard: [
          [{ text: "⚔️ APRI IL POST SU X", url }]
        ]
      }
    }
  );
});

bot.catch((err) => {
  console.error("Errore Telegram:", err);
});

export default webhookCallback(bot, "https");
