

import { createClient } from "@supabase/supabase-js";
import crypto from "node:crypto";

const BOT_TOKEN = process.env.BOT_TOKEN;
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SECRET_KEY = process.env.SUPABASE_SECRET_KEY;

const supabase = createClient(
  SUPABASE_URL,
  SUPABASE_SECRET_KEY
);

const MAX_AUTH_AGE = 24 * 60 * 60;

function verifyTelegramInitData(initData) {
  if (!initData || !BOT_TOKEN) return null;

  try {
    const params = new URLSearchParams(initData);
    const receivedHash = params.get("hash");

    if (!receivedHash) return null;

    params.delete("hash");

    const authDate = Number(params.get("auth_date"));

    if (
      !Number.isSafeInteger(authDate) ||
      Math.floor(Date.now() / 1000) - authDate > MAX_AUTH_AGE ||
      authDate > Math.floor(Date.now() / 1000) + 60
    ) {
      return null;
    }

    const dataCheckString = [...params.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, value]) => `${key}=${value}`)
      .join("\n");

    const secretKey = crypto
      .createHmac("sha256", "WebAppData")
      .update(BOT_TOKEN)
      .digest();

    const calculatedHash = crypto
      .createHmac("sha256", secretKey)
      .update(dataCheckString)
      .digest("hex");

    const received = Buffer.from(receivedHash, "hex");
    const calculated = Buffer.from(calculatedHash, "hex");

    if (
      received.length !== calculated.length ||
      !crypto.timingSafeEqual(received, calculated)
    ) {
      return null;
    }

    const userText = params.get("user");
    if (!userText) return null;

    const user = JSON.parse(userText);

    if (!Number.isSafeInteger(user.id) || user.id <= 0) {
      return null;
    }

    return user;
  } catch {
    return null;
  }
}

function sendJson(res, status, data) {
  res.status(status).setHeader("Cache-Control", "no-store");
  return res.json(data);
}

export default async function handler(req, res) {
  if (req.method !== "GET" && req.method !== "POST") {
    res.setHeader("Allow", "GET, POST");
    return sendJson(res, 405, { error: "Method not allowed" });
  }

  if (!BOT_TOKEN || !SUPABASE_URL || !SUPABASE_SECRET_KEY) {
    return sendJson(res, 500, { error: "Server configuration error" });
  }

  const initData =
    req.method === "GET"
      ? req.headers["x-telegram-init-data"]
      : req.body?.initData;

  const telegramUser = verifyTelegramInitData(initData);

  if (!telegramUser) {
    return sendJson(res, 401, { error: "Invalid Telegram session" });
  }

  try {
    if (req.method === "GET") {
      const { data: symbols, error: symbolsError } = await supabase
        .from("christmas_symbols")
        .select("symbol_number")
        .order("symbol_number");

      if (symbolsError) throw symbolsError;

      const { data: picks, error: picksError } = await supabase
        .from("christmas_picks")
        .select("symbol_number");

      if (picksError) throw picksError;

      const { data: myPick, error: myPickError } = await supabase
        .from("christmas_picks")
        .select("symbol_number")
        .eq("telegram_id", telegramUser.id)
        .maybeSingle();

      if (myPickError) throw myPickError;

      const claimed = new Set(
        (picks || []).map((pick) => pick.symbol_number)
      );

      return sendJson(res, 200, {
        symbols: (symbols || []).map((symbol) => ({
          number: symbol.symbol_number,
          claimed: claimed.has(symbol.symbol_number)
        })),
        myPick: myPick?.symbol_number ?? null
      });
    }

    const symbolNumber = Number(req.body?.symbolNumber);

    if (
      !Number.isInteger(symbolNumber) ||
      symbolNumber < 1 ||
      symbolNumber > 100
    ) {
      return sendJson(res, 400, { error: "Invalid symbol number" });
    }

    const { data, error } = await supabase.rpc(
      "claim_christmas_seal",
      {
        p_symbol_number: symbolNumber,
        p_telegram_id: telegramUser.id,
        p_username: telegramUser.username || null,
        p_first_name: telegramUser.first_name || null
      }
    );

    if (error) throw error;

    const statusCode =
      data?.status === "success" ? 200 :
      data?.status === "already_picked" ? 409 :
      data?.status === "unavailable" ? 409 :
      400;

    return sendJson(res, statusCode, data);
  } catch (error) {
    console.error("Christmas API error:", error);
    return sendJson(res, 500, { error: "Internal server error" });
  }
}
