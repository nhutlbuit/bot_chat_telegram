


import "dotenv/config";
import TelegramBot from "node-telegram-bot-api";
import OpenAI from "openai";

// ================= CONFIG =================
const NEWS_API_KEY = "a4d673bf1ae44625a3cb240a15faa341";
const BOT_TOKEN = "8558835538:AAGWXb__19unJSNSlPqpo3Rv0jvVA3lbZzY";
const OPENROUTER_API_KEYS = [
  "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"
];

/*
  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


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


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
*/

const OPENROUTER_API_KEY = OPENROUTER_API_KEYS[Math.floor(Math.random() * OPENROUTER_API_KEYS.length)]; 

const MAX_STORE = 200;
const DEFAULT_SUMMARY = 5;
const COOLDOWN_MS = 60_000; // 1 phút
// =========================================

if (!BOT_TOKEN || !OPENROUTER_API_KEY) {
  console.error("❌ Thiếu BOT_TOKEN hoặc OPENROUTER_API_KEY");
  process.exit(1);
}
/*  
npm init -y
npm install node-telegram-bot-api openai dotenv   node-fetch
*/
// Telegram
const bot = new TelegramBot(BOT_TOKEN, { polling: true });

// OpenRouter client (OpenAI-compatible)
const client = new OpenAI({
  apiKey: OPENROUTER_API_KEY,
  baseURL: "https://openrouter.ai/api/v1",
  defaultHeaders: {
    "HTTP-Referer": "https://localhost", // tuỳ ý
    "X-Title": "Telegram Summary Bot"
  }
});

// Store tin nhắn theo chat
const messageStore = {};
const lastSummaryTime = {};

// ================= LƯU TIN NHẮN =================
bot.on("message", (msg) => {
  const chatId = msg.chat.id;

  // Bỏ lệnh
  if (msg.text?.startsWith("/")) return;

  const text = msg.text || msg.caption;
  if (!text) return;

  if (!messageStore[chatId]) messageStore[chatId] = [];

  messageStore[chatId].push({
    user: msg.from?.username || msg.from?.first_name || "unknown",
    text
  });

  if (messageStore[chatId].length > MAX_STORE) {
    messageStore[chatId].shift();
  }

 // console.log(`📥 [${chatId}] stored: ${messageStore[chatId].length}`);
});

// ================= SUMMARY COMMAND =================
// Dùng: /sum | /sum 50 | /sum 200
bot.onText(/\/sum\s?(\d+)?/, async (msg, match) => {
  const chatId = msg.chat.id;

  // Cooldown chống spam
  const now = Date.now();
  if (lastSummaryTime[chatId] && now - lastSummaryTime[chatId] < COOLDOWN_MS) {
    return bot.sendMessage(chatId, "⏳ Đợi 1 phút rồi tóm tắt lại.");
  }
  lastSummaryTime[chatId] = now;

  let limit = parseInt(match[1]) || DEFAULT_SUMMARY;
  limit = Math.min(limit, MAX_STORE);

  const messages = messageStore[chatId]?.slice(-limit);
  if (!messages || messages.length < 5) {
    return bot.sendMessage(chatId, "❌ Chưa đủ tin nhắn để tóm tắt.");
  }

  await bot.sendMessage(chatId, `🧠 Đang tóm tắt ${messages.length} tin...`);

  // Ghép nội dung (cắt mỗi tin cho an toàn token)
  const content = messages
    .map(m => `${m.user}: ${m.text.slice(0, 200)}`)
    .join("\n");

  const prompt = `
Bạn là AI chuyên tóm tắt hội thoại Telegram (tiếng Việt).

Yêu cầu:
- Tóm tắt nội dung ngắn gọn, xúc tích

CHAT:
${content}
`;

  try {
    const completion = await client.chat.completions.create({
      model: "deepseek/deepseek-chat",
      temperature: 0.3,
      messages: [
        { role: "system", content: "Bạn là trợ lý tóm tắt chat." },
        { role: "user", content: prompt }
      ]
    });

    const summary = completion.choices[0].message.content;
    await bot.sendMessage(chatId, summary);
  } catch (err) {
    console.error("❌ DEEPSEEK ERROR:", err?.response?.data || err);
    await bot.sendMessage(chatId, "❌ Lỗi khi tóm tắt (DeepSeek).");
  }
});

// ================= ASK COMMAND =================
// Dùng: /ask câu hỏi
bot.onText(/\/ask\s+(.+)/, async (msg, match) => {
  const chatId = msg.chat.id;
  const question = match[1];

  const messages = messageStore[chatId]?.slice(-100);
  if (!messages || messages.length < 5) {
    return bot.sendMessage(chatId, "❌ Chưa đủ ngữ cảnh để trả lời.");
  }

  const context = messages
    .map(m => `${m.user}: ${m.text.slice(0, 150)}`)
    .join("\n");

  const prompt = `
Dựa trên cuộc trò chuyện Telegram sau, hãy trả lời câu hỏi.
YÊU CẦU:
- Trả lời TỐI ĐA 50 TỪ
- Ngắn gọn, đúng trọng tâm
- Không suy đoán nếu không có thông tin

CHAT:
${context}

CÂU HỎI:
${question}
`;

  try {
    const completion = await client.chat.completions.create({
      model: "deepseek/deepseek-chat",
      temperature: 0.2,
      max_tokens: 120,
      messages: [
        { role: "system", content: "Bạn trả lời cực kỳ ngắn gọn." },
        { role: "user", content: prompt }
      ]
    });

    const answer = completion.choices[0].message.content;
    await bot.sendMessage(chatId, answer);

  } catch (err) {
    console.error("❌ ASK ERROR:", err?.response?.data || err);
    await bot.sendMessage(chatId, "❌ Lỗi khi trả lời câu hỏi.");
  }
});

// ================= MENTION BOT ASK =================
bot.on("message", async (msg) => {
  if (!msg.text) return;

  const chatId = msg.chat.id;
  const text = msg.text;

  // Tên bot (đúng username bot của anh)
  const BOT_USERNAME = "KeNoLebot";

  // Chỉ trigger khi mention bot
  if (!text.includes(`@${BOT_USERNAME}`)) return;

  // Lấy câu hỏi (bỏ @bot)
  const question = text.replace(`@${BOT_USERNAME}`, "").trim();
  if (!question) return;

  const messages = messageStore[chatId]?.slice(-80);
  if (!messages || messages.length < 5) {
    return bot.sendMessage(chatId, "Chưa đủ thông tin để trả lời.");
  }

  const context = messages
    .map(m => `${m.user}: ${m.text.slice(0, 120)}`)
    .join("\n");

  const prompt = `
Bạn là bot Telegram phong cách CHỢ BÚA – LÁO CÁ – SẠO CHÓ - CHÉM GIÓ - CÀ KHỊA MẶN.

QUY TẮC BẮT BUỘC:
- Trả lời TỐI ĐA 300 TỪ
- Ưu tiên 1 đến 2 câu
- Giọng đời, xóc xỉa, mỉa mai, sạo chó, chém gió, ăn không nói có, láo chó, nói đạo lý, lý sự
- Chửi thề thoải mái, chợ búa
- Không xin lỗi, hay giảng đạo
- Không giải thích dài dòng

PHONG CÁCH:
- Cà khịa kiểu chợ, nói thẳng, lạnh
- Có thể phũ, có thể mỉa
- Nếu không có gì hay để khen → nói thẳng là không có
- Ưu tiên câu ngắn, gọn, “đâm nhẹ mà đau”

Nếu có nhắc đến người dùng:
- Bắt đầu câu bằng @username
- Không bịa chuyện, chỉ nhận xét theo ngữ cảnh chung

CHAT:
${context}

YÊU CẦU:
${question}
`;

  try {
    const completion = await client.chat.completions.create({
      model: "deepseek/deepseek-chat",
      temperature: 1,
      max_tokens: 80,
      messages: [
        { role: "system", content: "Bạn trả lời ngắn, phũ vừa phải" },
        { role: "user", content: prompt }
      ]
    });

    const answer = completion.choices[0].message.content;
    await bot.sendMessage(chatId, answer);

  } catch (err) {
    console.error("❌ MENTION ASK ERROR:", err?.response?.data?.error?.message || err);

      const msgText = String(err);

  if (msgText.includes("402") || msgText.includes("credits")  || msgText.includes("afford")) {
    // Fallback cà khịa cứng
    const fallback = [
      "Nói vậy là đủ hiểu rồi.",
      "Không cần nói thêm.",
      "Tự hiểu là chính.",
      "Không có gì đáng bàn thêm.",
      "Câu hỏi này không cần trả lời dài."
    ];

    const reply = fallback[Math.floor(Math.random() * fallback.length)];
    await bot.sendMessage(chatId, reply);
  }

  await bot.sendMessage(chatId, "⚠️ Bot đang hết năng lượng, thử lại sau.");
  }
});

// ================= TOP SPAM COMMAND =================
bot.onText(/\/topspam/, (msg) => {
  const chatId = msg.chat.id;
  const messages = messageStore[chatId];

  if (!messages || messages.length < 5) {
    return bot.sendMessage(chatId, "❌ Chưa đủ dữ liệu để thống kê.");
  }

  // Đếm tin theo user
  const countMap = {};
  for (const m of messages) {
    countMap[m.user] = (countMap[m.user] || 0) + 1;
  }

  // Sort giảm dần
  const sorted = Object.entries(countMap)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5);

  if (sorted.length === 0) {
    return bot.sendMessage(chatId, "Không có ai đáng chú ý hôm nay.");
  }

  const rankEmoji = ["🥇", "🥈", "🥉", "😅", "🙂"];
  const comments = [
    "nhiệt tình quá mức",
    "nói nhiều nhưng vẫn chưa hết ý",
    "tham gia cho vui",
    "có mặt cho đủ đội hình",
    "im lặng là vàng"
  ];

  let text = "📊 TOP SPAM GẦN ĐÂY\n\n";

  sorted.forEach(([user, count], i) => {
    const emoji = rankEmoji[i] || "•";
    const comment = comments[i] || "";
    text += `${emoji} @${user} – ${count} tin (${comment})\n`;
  });

  bot.sendMessage(chatId, text);
});

// ================= TOP QUIET COMMAND =================
bot.onText(/\/topquiet/, (msg) => {
  const chatId = msg.chat.id;
  const messages = messageStore[chatId];

  if (!messages || messages.length < 5) {
    return bot.sendMessage(chatId, "❌ Chưa đủ dữ liệu để thống kê.");
  }

  // Đếm tin theo user
  const countMap = {};
  for (const m of messages) {
    countMap[m.user] = (countMap[m.user] || 0) + 1;
  }

  // Sort tăng dần (ít nói nhất)
  const sorted = Object.entries(countMap)
    .sort((a, b) => a[1] - b[1])
    .slice(0, 5);

  if (sorted.length === 0) {
    return bot.sendMessage(chatId, "Không có ai đủ im lặng để nhắc tới.");
  }

  const rankEmoji = ["🥇", "🥈", "🥉", "😶", "🙂"];
  const comments = [
    "im lặng chiến lược",
    "nói đúng lúc",
    "quan sát là chính",
    "có mặt nhưng không ồn",
    "im lặng là vàng"
  ];

  let text = "🤫 TOP QUIET GẦN ĐÂY\n\n";

  sorted.forEach(([user, count], i) => {
    const emoji = rankEmoji[i] || "•";
    const comment = comments[i] || "";
    text += `${emoji} @${user} – ${count} tin (${comment})\n`;
  });

  bot.sendMessage(chatId, text);
});

// ================= TOP WORD COMMAND =================
bot.onText(/\/topword/, (msg) => {
  const chatId = msg.chat.id;
  const messages = messageStore[chatId];

  if (!messages || messages.length < 5) {
    return bot.sendMessage(chatId, "❌ Chưa đủ dữ liệu để thống kê.");
  }

  // Đếm tổng số từ theo user
  const wordMap = {};

  for (const m of messages) {
    const words = m.text.trim().split(/\s+/).filter(Boolean);
    const count = words.length;

    wordMap[m.user] = (wordMap[m.user] || 0) + count;
  }

  // Sort giảm dần (nói dài nhất)
  const sorted = Object.entries(wordMap)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5);

  if (sorted.length === 0) {
    return bot.sendMessage(chatId, "Không có ai đủ dài để thống kê.");
  }

  const rankEmoji = ["🥇", "🥈", "🥉", "📜", "📝"];
  const comments = [
    "mỗi câu là một bài",
    "nói chậm mà dài",
    "ý nhiều hơn câu",
    "chưa biết dừng",
    "viết cho đã tay"
  ];

  let text = "🧾 TOP WORD GẦN ĐÂY\n\n";

  sorted.forEach(([user, count], i) => {
    const emoji = rankEmoji[i] || "•";
    const comment = comments[i] || "";
    text += `${emoji} @${user} – ${count.toLocaleString()} từ (${comment})\n`;
  });

  bot.sendMessage(chatId, text);
});

import fetch from "node-fetch";

// ================= WORLD NEWS COMMAND =================
// Dùng: /world mỹ nga | /world ukraine russia | /world us china
bot.onText(/\/world\s+(.+)/i, async (msg, match) => {
  const chatId = msg.chat.id;
  const keyword = match[1].trim();

  if (!keyword) {
    return bot.sendMessage(chatId, "❌ Cú pháp: /world <từ khoá>");
  }

  await bot.sendMessage(chatId, `🌍 Đang cập nhật tình hình: "${keyword}"...`);

  try {
    const url =
      `https://newsapi.org/v2/everything` +
      `?q=${encodeURIComponent(keyword)}` +
      `&language=en` +
      `&sortBy=publishedAt` +
      `&pageSize=5` +
      `&apiKey=${NEWS_API_KEY}`;

    const res = await fetch(url);
    const data = await res.json();

    if (data.status !== "ok" || !data.articles || data.articles.length === 0) {
      return bot.sendMessage(chatId, "❌ Không tìm thấy tin phù hợp.");
    }

    // Lấy 3–5 tin mới nhất
    const articles = data.articles.slice(0, 5);

    let text = `📰 *TIN TỨC GẦN ĐÂY: ${keyword.toUpperCase()}*\n\n`;

    articles.forEach((a, i) => {
      const title = a.title || "Không tiêu đề";
      const source = a.source?.name || "Unknown";
      const time = a.publishedAt
        ? new Date(a.publishedAt).toLocaleString("vi-VN")
        : "";

      text += `• *${title}*\n`;
      text += `  _${source} – ${time}_\n\n`;
    });

    await bot.sendMessage(chatId, text, { parse_mode: "Markdown" });

  } catch (err) {
    console.error("❌ WORLD ERROR:", err);
    await bot.sendMessage(chatId, "❌ Lỗi khi lấy tin tức thế giới.");
  }
});



console.log("🤖 Bot Telegram DeepSeek đã chạy...");
