
import { Bot, webhookCallback } from "grammy";
import { createClient } from "@supabase/supabase-js";

const token = process.env.BOT_TOKEN;
const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SECRET_KEY;
const adminTelegramId = Number(process.env.ADMIN_TELEGRAM_ID);

if (
  !token ||
  !supabaseUrl ||
  !supabaseKey ||
  !Number.isSafeInteger(adminTelegramId) ||
  adminTelegramId <= 0
) {
  throw new Error("Missing or invalid environment variables");
}

const supabase = createClient(supabaseUrl, supabaseKey);
const bot = new Bot(token);

function isAdmin(ctx) {
  return ctx.from?.id === adminTelegramId;
}

function isPrivate(ctx) {
  return ctx.chat?.type === "private";
}

async function registerLegionary(user) {
  const { error } = await supabase
    .from("legionaries")
    .upsert({
      telegram_id: user.id,
      username: user.username ?? null,
      first_name: user.first_name ?? "Legionary"
    }, { onConflict: "telegram_id" });

  if (error) throw new Error(error.message);
}

// START
bot.command("start", async (ctx) => {
  await registerLegionary(ctx.from);

  await ctx.reply(
    "🏛️ WELCOME TO SESTERTIVS RAID BOT!\n\n" +
    "Welcome, Legionary!\n\n" +
    "Available commands:\n" +
    "/raid LINK - Create a new raid\n" +
    "/leaderboard - View the Legion leaderboard\n\n" +
    "ONE VISION. ONE COMMUNITY. ONE LEGION."
  );
});

// CREATE RAID
bot.command("raid", async (ctx) => {
  await registerLegionary(ctx.from);

  const url = String(ctx.match ?? "").trim();

  if (!/^https:\/\/(www\.)?(x\.com|twitter\.com)\/[^ ]+$/i.test(url)) {
    await ctx.reply(
      "Invalid link.\n\nUse: /raid https://x.com/username/status/123456"
    );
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
    await ctx.reply("Unable to create the raid. Please try again.");
    return;
  }

  await ctx.reply(
    "🏛️ A NEW CALL TO THE LEGION!\n\n" +
    `Raid #${raid.id}\n\n` +
    "Choose your action below.\n" +
    "All actions are subject to administrator approval before points are awarded.\n\n" +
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

// DECLARE RAID ACTIONS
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

    if (error) throw error;

    if (!data) {
      await ctx.answerCallbackQuery({
        text: "You have already declared this action!"
      });
      return;
    }

    await ctx.answerCallbackQuery({
      text: "Action submitted for administrator review."
    });

  } catch (error) {
    console.error("Raid action error:", error);

    await ctx.answerCallbackQuery({
      text: "Unable to record your action. Please try again.",
      show_alert: true
    });
  }
});

// ADMIN PANEL
bot.command("admin", async (ctx) => {
  if (!isAdmin(ctx) || !isPrivate(ctx)) {
    await ctx.reply("⛔ Access denied. Administrator access only.");
    return;
  }

  const { data, error } = await supabase
    .from("raid_actions")
    .select("id, raid_id, telegram_id, action_type, declared_at")
    .eq("verification_status", "declared")
    .order("declared_at", { ascending: true })
    .limit(10);

  if (error) {
    console.error("Admin panel error:", error);
    await ctx.reply("Unable to load pending actions.");
    return;
  }

  if (!data?.length) {
    await ctx.reply(
      "🏛️ SESTERTIVS ADMIN PANEL\n\n" +
      "No actions are currently waiting for review."
    );
    return;
  }

  await ctx.reply(
    "🏛️ SESTERTIVS ADMIN PANEL\n\n" +
    `Pending actions: ${data.length}\n\n` +
    "Review the declarations below."
  );

  for (const action of data) {
    const points = {
      like: 1,
      repost: 3,
      comment: 2
    };

    await ctx.reply(
      `⚔️ ACTION #${action.id}\n\n` +
      `Legionary ID: ${action.telegram_id}\n` +
      `Raid: #${action.raid_id}\n` +
      `Action: ${action.action_type.toUpperCase()}\n` +
      `Potential points: +${points[action.action_type]}\n` +
      `Declared: ${action.declared_at}`,
      {
        reply_markup: {
          inline_keyboard: [[
            {
              text: "✅ APPROVE",
              callback_data: `review:${action.id}:verified`
            },
            {
              text: "❌ REJECT",
              callback_data: `review:${action.id}:rejected`
            }
          ]]
        }
      }
    );
  }
});

// APPROVE OR REJECT ACTIONS
bot.callbackQuery(/^review:(\d+):(verified|rejected)$/, async (ctx) => {
  if (!isAdmin(ctx)) {
    await ctx.answerCallbackQuery({
      text: "⛔ Unauthorized administrator.",
      show_alert: true
    });
    return;
  }

  const [, actionId, decision] = ctx.match;

  try {
    const { data, error } = await supabase.rpc(
      "review_raid_action",
      {
        p_action_id: Number(actionId),
        p_decision: decision,
        p_admin_telegram_id: ctx.from.id
      }
    );

    if (error) throw error;

    if (!data) {
      await ctx.answerCallbackQuery({
        text: "This action has already been reviewed.",
        show_alert: true
      });
      return;
    }

    await ctx.answerCallbackQuery({
      text: decision === "verified"
        ? "✅ Action approved. Points awarded."
        : "❌ Action rejected."
    });

    await ctx.editMessageReplyMarkup({
      inline_keyboard: []
    });

  } catch (error) {
    console.error("Admin review error:", error);

    await ctx.answerCallbackQuery({
      text: "Unable to review this action.",
      show_alert: true
    });
  }
});

// MANUAL POINT ADJUSTMENTS
bot.command("points", async (ctx) => {
  if (!isAdmin(ctx) || !isPrivate(ctx)) {
    await ctx.reply("⛔ Access denied. Administrator access only.");
    return;
  }

  const parts = String(ctx.match ?? "").trim().split(/\s+/);

  if (parts.length < 3) {
    await ctx.reply(
      "POINTS ADJUSTMENT\n\n" +
      "Use:\n" +
      "/points TELEGRAM_ID +5 Reason\n" +
      "/points TELEGRAM_ID -3 Reason"
    );
    return;
  }

  const telegramId = Number(parts[0]);
  const points = Number(parts[1]);
  const reason = parts.slice(2).join(" ");

  if (
    !Number.isSafeInteger(telegramId) ||
    telegramId <= 0 ||
    !Number.isInteger(points) ||
    points === 0 ||
    Math.abs(points) > 1000 ||
    reason.length < 3
  ) {
    await ctx.reply("Invalid Telegram ID, points amount or reason.");
    return;
  }

  try {
    const { data, error } = await supabase.rpc(
      "adjust_legionary_points",
      {
        p_telegram_id: telegramId,
        p_points: points,
        p_reason: reason,
        p_admin_telegram_id: ctx.from.id,
        p_idempotency_key:
          `admin:${ctx.from.id}:${Date.now()}`
      }
    );

    if (error) throw error;

    if (!data) {
      await ctx.reply("This adjustment has already been recorded.");
      return;
    }

    await ctx.reply(
      "🏛️ POINTS UPDATED\n\n" +
      `Legionary ID: ${telegramId}\n` +
      `Adjustment: ${points > 0 ? "+" : ""}${points}\n` +
      `Reason: ${reason}`
    );

  } catch (error) {
    console.error("Points adjustment error:", error);
    await ctx.reply("Unable to update points.");
  }
});

// LEADERBOARD
bot.command("leaderboard", async (ctx) => {
  const { data, error } = await supabase
    .from("legion_leaderboard")
    .select("username, first_name, points, position, telegram_id")
    .neq("telegram_id", 1286327704)
    .order("points", { ascending: false })
    .limit(10);

  if (error) {
    console.error("Leaderboard error:", error);
    await ctx.reply("Unable to load the leaderboard.");
    return;
  }

  if (!data?.length) {
    await ctx.reply("The Legion leaderboard is currently empty.");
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
    "⚔️ OFFICIAL LEADERBOARD\n\n" +
    ranking.join("\n")
  );
});

// CHRISTMAS GAME TEMPORARILY DISABLED
bot.command("christmas", async (ctx) => {
  await ctx.reply(
    "🎄 SESTERTIVS CHRISTMAS\n\n" +
    "The Christmas game is currently under development.\n" +
    "The Legion will be notified when it is ready. ⚔️"
  );
});

// CHRISTMAS ADMIN TEMPORARILY DISABLED
bot.command("christmasadmin", async (ctx) => {
  if (!isAdmin(ctx) || !isPrivate(ctx)) {
    await ctx.reply("⛔ Access denied. Administrator access only.");
    return;
  }

  await ctx.reply(
    "🎄 Christmas administration is temporarily disabled."
  );
});

// OLD CHRISTMAS BUTTONS TEMPORARILY DISABLED
bot.callbackQuery(/^xmas:(used|pick):(\d+)$/, async (ctx) => {
  await ctx.answerCallbackQuery({
    text: "🎄 Christmas game is temporarily closed.",
    show_alert: true
  });
});

bot.catch((err) => {
  console.error("Telegram error:", err);
});

export default webhookCallback(bot, "https");
