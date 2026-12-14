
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

const CHRISTMAS_END_DATE = "2026-12-25";

function isAdmin(ctx) {
  return ctx.from?.id === adminTelegramId;
}

function isPrivate(ctx) {
  return ctx.chat?.type === "private";
}

function romeDate() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Rome",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(new Date());

  const values = {};
  for (const part of parts) {
    values[part.type] = part.value;
  }

  return `${values.year}-${values.month}-${values.day}`;
}

function christmasIsOpen() {
  return romeDate() <= CHRISTMAS_END_DATE;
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

async function getChristmasKeyboard() {
  const { data: symbols, error: symbolsError } = await supabase
    .from("christmas_symbols")
    .select("symbol_number")
    .order("symbol_number", { ascending: true });

  if (symbolsError) throw symbolsError;

  const { data: picks, error: picksError } = await supabase
    .from("christmas_picks")
    .select("symbol_number");

  if (picksError) throw picksError;

  const taken = new Set(
    (picks ?? []).map(item => item.symbol_number)
  );

  const keyboard = [];

  for (let row = 0; row < 10; row++) {
    const buttons = [];

    for (let col = 0; col < 10; col++) {
      const number = row * 10 + col + 1;

      if (!(symbols ?? []).some(
        item => item.symbol_number === number
      )) {
        continue;
      }

      const label = String(number).padStart(2, "0");

      buttons.push({
        text: taken.has(number)
          ? `🔒 ${label}`
          : `🎁 ${label}`,
        callback_data: taken.has(number)
          ? `xmas:used:${number}`
          : `xmas:pick:${number}`
      });
    }

    if (buttons.length) keyboard.push(buttons);
  }

  return {
    inline_keyboard: keyboard
  };
}

// START
bot.command("start", async (ctx) => {
  await registerLegionary(ctx.from);

  await ctx.reply(
    "🏛️ WELCOME TO SESTERTIVS RAID BOT!\n\n" +
    "Welcome, Legionary!\n\n" +
    "Available commands:\n" +
    "/raid LINK - Create a new raid\n" +
    "/leaderboard - View the Legion leaderboard\n" +
    "/christmas - Enter the Christmas game\n\n" +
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

// CHRISTMAS GAME
bot.command("christmas", async (ctx) => {
  if (!isPrivate(ctx)) {
    await ctx.reply(
      "🎄 Please open the bot in private chat and send /christmas."
    );
    return;
  }

  try {
    await registerLegionary(ctx.from);

    if (!christmasIsOpen()) {
      await ctx.reply("🎄 The Christmas game is now closed. Thank you, Legionary!");
      return;
    }

    const { data: existingPick, error: existingError } = await supabase
      .from("christmas_picks")
      .select("symbol_number")
      .eq("telegram_id", ctx.from.id)
      .maybeSingle();

    if (existingError) throw existingError;

    if (existingPick) {
      const { data: symbol, error: symbolError } = await supabase
        .from("christmas_symbols")
        .select("reward_text")
        .eq("symbol_number", existingPick.symbol_number)
        .single();

      if (symbolError) throw symbolError;

      await ctx.reply(
        "🎄 YOU HAVE ALREADY CHOSEN!\n\n" +
        `Your symbol: #${String(existingPick.symbol_number).padStart(2, "0")}\n\n` +
        `${symbol.reward_text}\n\n` +
        "Each Legionary can choose only one symbol."
      );
      return;
    }

    const keyboard = await getChristmasKeyboard();

    await ctx.reply(
      "🏛️ SESTERTIVS CHRISTMAS\n" +
      "🎄 THE 100 SYMBOLS 🎄\n\n" +
      "Choose your Christmas symbol!\n\n" +
      "⚔️ Only ONE symbol per Legionary.\n" +
      "🎁 Each symbol can be chosen only once.\n" +
      "🔒 Your choice cannot be changed.\n\n" +
      "Choose carefully, Legionary!",
      {
        reply_markup: keyboard
      }
    );

  } catch (error) {
    console.error("Christmas game error:", error);
    await ctx.reply("Unable to open the Christmas game. Please try again.");
  }
});

// ALREADY USED SYMBOL
bot.callbackQuery(/^xmas:used:(\d+)$/, async (ctx) => {
  await ctx.answerCallbackQuery({
    text: "🔒 This symbol has already been chosen!",
    show_alert: true
  });
});

// CHOOSE SYMBOL
bot.callbackQuery(/^xmas:pick:(\d+)$/, async (ctx) => {
  const symbolNumber = Number(ctx.match[1]);

  if (!isPrivate(ctx)) {
    await ctx.answerCallbackQuery({
      text: "Please play in the private bot chat.",
      show_alert: true
    });
    return;
  }

  if (!Number.isInteger(symbolNumber) || symbolNumber < 1 || symbolNumber > 100) {
    await ctx.answerCallbackQuery({
      text: "Invalid symbol.",
      show_alert: true
    });
    return;
  }

  if (!christmasIsOpen()) {
    await ctx.answerCallbackQuery({
      text: "🎄 The Christmas game is closed.",
      show_alert: true
    });
    return;
  }

  try {
    await registerLegionary(ctx.from);

    const { data: inserted, error: insertError } = await supabase
      .from("christmas_picks")
      .insert({
        symbol_number: symbolNumber,
        telegram_id: ctx.from.id,
        username: ctx.from.username ?? null,
        first_name: ctx.from.first_name ?? "Legionary"
      })
      .select("symbol_number")
      .single();

    if (insertError) {
      if (insertError.code === "23505") {
        const { data: previousPick, error: previousError } = await supabase
          .from("christmas_picks")
          .select("symbol_number")
          .eq("telegram_id", ctx.from.id)
          .maybeSingle();

        if (previousError) throw previousError;

        if (previousPick) {
          await ctx.answerCallbackQuery({
            text: `You already chose symbol #${previousPick.symbol_number}.`,
            show_alert: true
          });
        } else {
          await ctx.answerCallbackQuery({
            text: "🔒 This symbol has already been chosen by another Legionary.",
            show_alert: true
          });
        }
        return;
      }

      throw insertError;
    }

    const { data: symbol, error: symbolError } = await supabase
      .from("christmas_symbols")
      .select("reward_text")
      .eq("symbol_number", inserted.symbol_number)
      .single();

    if (symbolError) throw symbolError;

    const keyboard = await getChristmasKeyboard();

    await ctx.answerCallbackQuery({
      text: "🎄 Your symbol has been selected!"
    });

    await ctx.editMessageText(
      "🏛️ SESTERTIVS CHRISTMAS\n\n" +
      `🎁 YOU CHOSE SYMBOL #${String(symbolNumber).padStart(2, "0")}!\n\n` +
      `${symbol.reward_text}\n\n` +
      "Your choice has been registered.\n" +
      "⚔️ ONE SYMBOL. ONE LEGIONARY.",
      {
        reply_markup: keyboard
      }
    );

  } catch (error) {
    console.error("Christmas selection error:", error);

    await ctx.answerCallbackQuery({
      text: "Unable to register your choice. Please try again.",
      show_alert: true
    });
  }
});

// CHRISTMAS ADMIN
bot.command("christmasadmin", async (ctx) => {
  if (!isAdmin(ctx) || !isPrivate(ctx)) {
    await ctx.reply("⛔ Administrator access only.");
    return;
  }

  try {
    const { data: picks, error } = await supabase
      .from("christmas_picks")
      .select("symbol_number, telegram_id, username, first_name, picked_at")
      .order("picked_at", { ascending: true });

    if (error) throw error;

    const total = picks?.length ?? 0;
    const remaining = 100 - total;

    let message =
      "🏛️ SESTERTIVS CHRISTMAS ADMIN\n\n" +
      `🎁 Symbols selected: ${total}/100\n` +
      `🔓 Symbols remaining: ${remaining}\n\n`;

    if (!total) {
      message += "No symbols have been selected yet.";
    } else {
      message += "LATEST SELECTIONS:\n\n";

      for (const pick of picks.slice(-20).reverse()) {
        const name = pick.username
          ? "@" + pick.username
          : pick.first_name ?? "Unknown";

        message +=
          `#${String(pick.symbol_number).padStart(2, "0")} — ${name}\n` +
          `ID: ${pick.telegram_id}\n\n`;
      }
    }

    await ctx.reply(message);

  } catch (error) {
    console.error("Christmas admin error:", error);
    await ctx.reply("Unable to load Christmas results.");
  }
});

bot.catch((err) => {
  console.error("Telegram error:", err);
});

export default webhookCallback(bot, "https");
