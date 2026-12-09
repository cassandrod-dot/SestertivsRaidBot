
import { Bot, webhookCallback } from "grammy";
import { createClient } from "@supabase/supabase-js";

const token = process.env.BOT_TOKEN;
const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SECRET_KEY;

if (!token || !supabaseUrl || !supabaseKey) {
  throw new Error("Missing required environment variables");
}

const supabase = createClient(supabaseUrl, supabaseKey);
const bot = new Bot(token);

async function registerLegionary(user) {
  const { error } = await supabase
    .from("legionaries")
    .upsert({
      telegram_id: user.id,
      username: user.username ?? null,
      first_name: user.first_name ?? "Legionary"
    }, { onConflict: "telegram_id" });

  if (error) {
    throw new Error(`Registration error: ${error.message}`);
  }
}

bot.command("start", async (ctx) => {
  await registerLegionary(ctx.from);

  await ctx.reply(
    "🏛️ SESTERTIVS RAID BOT\n\n" +
    "Welcome, Legionary!\n\n" +
    "Commands:\n" +
    "/raid LINK - Create a raid\n" +
    "/classifica - View leaderboard\n\n" +
    "ONE VISION. ONE COMMUNITY. ONE LEGION."
  );
});

bot.command("raid", async (ctx) => {
  await registerLegionary(ctx.from);

  const url = String(ctx.match ?? "").trim();

  if (!/^https:\/\/(www\.)?(x\.com|twitter\.com)\/[^ ]+$/i.test(url)) {
    await ctx.reply("Use: /raid https://x.com/username/status/123456");
    return;
  }

  const { data: raid, error } = await supabase
    .from("raids")
    .insert({
      post_url: url,
      created_by: ctx.from.id
    })
    .select("id")
    .single();

  if (error) {
    console.error("Raid creation error:", error);
    await ctx.reply("Unable to create raid.");
    return;
  }

  await ctx.reply(
    "🏛️ A NEW CALL TO THE LEGION!\n\n" +
    `Raid #${raid.id}\n\n` +
    "Declare your actions below.\n\n" +
    "⚔️ ONE VISION. ONE COMMUNITY. ONE LEGION.",
    {
      reply_markup: {
        inline_keyboard: [
          [{ text: "❤️ LIKE (+1)", callback_data: `raid:${raid.id}:like` }],
          [{ text: "🔁 REPOST (+3)", callback_data: `raid:${raid.id}:repost` }],
          [{ text: "💬 COMMENT (+2)", callback_data: `raid:${raid.id}:comment` }],
          [{ text: "⚔️ OPEN POST ON X", url }]
        ]
      }
    }
  );
});

bot.callbackQuery(/^raid:(\d+):(like|repost|comment)$/, async (ctx) => {
  const [, raidId, action] = ctx.match;

  try {
    await registerLegionary(ctx.from);

    const { data, error } = await supabase.rpc(
      "register_raid_action",
      {
        p_raid_id: Number(raidId),
        p_telegram_id: ctx.from.id,
        p_action_type: action
      }
    );

    if (error) {
      console.error("RAID ACTION RPC ERROR:", error);
      throw new Error(error.message);
    }

    if (!data) {
      await ctx.answerCallbackQuery({
        text: "You already declared this action!"
      });
      return;
    }

    const points = {
      like: 1,
      repost: 3,
      comment: 2
    };

    await ctx.answerCallbackQuery({
      text: `Action recorded! +${points[action]} points.`
    });

  } catch (error) {
    console.error("Raid action error:", error);

    await ctx.answerCallbackQuery({
      text: "Unable to record action. Try again.",
      show_alert: true
    });
  }
});

bot.command("classifica", async (ctx) => {
  const { data, error } = await supabase
    .from("legion_leaderboard")
    .select("username, first_name, points, position")
    .order("points", { ascending: false })
    .limit(10);

  if (error) {
    console.error("Leaderboard error:", error);
    await ctx.reply("Unable to load leaderboard.");
    return;
  }

  if (!data?.length) {
    await ctx.reply("The Legion leaderboard is empty.");
    return;
  }

  const ranking = data.map((user) => {
    const name = user.username
      ? "@" + user.username
      : user.first_name;

    return `${user.position}. ${name} — ${user.points} points`;
  });

  await ctx.reply(
    "🏛️ SESTERTIVS LEGION\n" +
    "⚔️ LEADERBOARD\n\n" +
    ranking.join("\n")
  );
});

bot.catch((err) => {
  console.error("Telegram error:", err);
});

export default webhookCallback(bot, "https");
