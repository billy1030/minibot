/**
 * TTS Text Sanitizer & Bible Verse Formatter
 *
 * Cleans HTML tags, HTML entities, and Markdown syntax before text-to-speech
 * playback, and optionally formats Bible chapter:verse references (e.g. 1:12-15)
 * into natural spoken Chinese (e.g. "一章 12 節至 15 節").
 */

export interface TtsSanitizeOptions {
  /** Convert Bible chapter:verse patterns into spoken form (default: true) */
  bibleMode?: boolean;
  /** Target TTS language ("cantonese" | "mandarin" | "english") */
  lang?: "cantonese" | "mandarin" | "english";
  /** Replacement string for fenced code blocks (default: " [Code Block] ") */
  codeBlockReplacement?: string;
}

const CHINESE_DIGITS = ["零", "一", "二", "三", "四", "五", "六", "七", "八", "九"];

/**
 * Convert an integer (1..199) to natural Chinese numerals (e.g. 1 -> "一", 12 -> "十二", 105 -> "一百零五").
 */
export function toChineseChapterNumber(num: number): string {
  if (!Number.isFinite(num) || num <= 0 || num >= 200) {
    return String(num);
  }
  if (num < 10) {
    return CHINESE_DIGITS[num];
  }
  if (num < 20) {
    return num === 10 ? "十" : `十${CHINESE_DIGITS[num % 10]}`;
  }
  if (num < 100) {
    const tens = Math.floor(num / 10);
    const ones = num % 10;
    return `${CHINESE_DIGITS[tens]}十${ones === 0 ? "" : CHINESE_DIGITS[ones]}`;
  }
  // 100..199
  const rem = num % 100;
  if (rem === 0) return "一百";
  if (rem < 10) return `一百零${CHINESE_DIGITS[rem]}`;
  if (rem < 20) return rem === 10 ? "一百一十" : `一百一${CHINESE_DIGITS[rem % 10]}`;
  const tens = Math.floor(rem / 10);
  const ones = rem % 10;
  return `一百${CHINESE_DIGITS[tens]}十${ones === 0 ? "" : CHINESE_DIGITS[ones]}`;
}

/**
 * Strip HTML tags, comments, and decode common HTML entities while preserving readable text.
 */
export function stripHtmlForTts(input: string): string {
  if (!input) return "";
  return input
    // Remove <think>...</think> reasoning blocks
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    // Remove <script> and <style> blocks
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    // Remove HTML comments
    .replace(/<!--[\s\S]*?-->/g, "")
    // Convert block/line-break tags to newlines for natural speech pauses
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(?:p|div|li|h[1-6]|tr|blockquote)>/gi, "\n")
    // Strip all remaining HTML tags (e.g. <u>, </u>, <b>, <span>, <sup>, etc.)
    .replace(/<\/?[a-zA-Z!][^>]*>/g, "")
    // Decode common HTML entities
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&mdash;/gi, "—")
    .replace(/&ndash;/gi, "–")
    .replace(/&hellip;/gi, "…")
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) && code > 0 ? String.fromCharCode(code) : " ";
    });
}

/**
 * Format Bible chapter:verse references (e.g. "1:12-15", "3:16", "1:12-2:3")
 * into spoken Chinese/Cantonese ("一章 12 節至 15 節", "三章 16 節") while
 * avoiding false positives on URLs, ports, and clock times (e.g. "14:30", "09:00-18:00").
 */
export function formatBibleVersesForTts(
  input: string,
  lang: "cantonese" | "mandarin" | "english" = "cantonese"
): string {
  if (!input) return "";

  // Match cross-chapter range (1:12-2:3), same-chapter range (1:12-15),
  // comma-separated verses (1:12, 15), or single verse (3:16).
  const bibleRegex =
    /(^|[^\dA-Za-z:/._])(\d{1,3})\s*[:：]\s*(\d{1,3})(?:\s*[-–—~]\s*(\d{1,3})\s*[:：]\s*(\d{1,3})|\s*[-–—~]\s*(\d{1,3})|\s*[,、]\s*(\d{1,3}))?(?=$|[^\dA-Za-z:/])/g;

  return input.replace(
    bibleRegex,
    (
      fullMatch,
      prefix: string,
      ch1Raw: string,
      v1Raw: string,
      ch2Raw?: string,
      v2CrossRaw?: string,
      v2SameRaw?: string,
      v2CommaRaw?: string,
      offset?: number,
      wholeStr?: string
    ) => {
      // Reject leading zeros like "09:00" (clock times)
      if (ch1Raw.length > 1 && ch1Raw.startsWith("0")) return fullMatch;
      if (v1Raw.length > 1 && v1Raw.startsWith("0")) return fullMatch;

      const ch1 = Number(ch1Raw);
      const v1 = Number(v1Raw);
      // Bible chapters: 1..150, verses: 1..176 (Psalm 119)
      if (ch1 < 1 || ch1 > 150 || v1 < 1 || v1 > 176) return fullMatch;

      // Reject if immediately followed by time indicators (AM/PM/點/時/分) or seconds (:ss)
      const endPos = (offset ?? 0) + fullMatch.length;
      const trailing = (wholeStr ?? "").slice(endPos, endPos + 6);
      if (/^\s*(?:am|pm|a\.m\.|p\.m\.|點|時|分|:)/i.test(trailing)) {
        return fullMatch;
      }

      // Cross-chapter range: e.g. 1:12-2:3
      if (ch2Raw !== undefined && v2CrossRaw !== undefined) {
        if (ch2Raw.length > 1 && ch2Raw.startsWith("0")) return fullMatch;
        if (v2CrossRaw.length > 1 && v2CrossRaw.startsWith("0")) return fullMatch;
        const ch2 = Number(ch2Raw);
        const v2 = Number(v2CrossRaw);
        if (ch2 < 1 || ch2 > 150 || v2 < 1 || v2 > 176) return fullMatch;

        if (lang === "english") {
          return `${prefix}chapter ${ch1} verse ${v1} to chapter ${ch2} verse ${v2}`;
        }
        return `${prefix}${toChineseChapterNumber(ch1)}章 ${v1} 節至 ${toChineseChapterNumber(ch2)}章 ${v2} 節`;
      }

      // Same-chapter range: e.g. 1:12-15
      if (v2SameRaw !== undefined) {
        if (v2SameRaw.length > 1 && v2SameRaw.startsWith("0")) return fullMatch;
        const v2 = Number(v2SameRaw);
        if (v2 < 1 || v2 > 176) return fullMatch;

        if (lang === "english") {
          return `${prefix}chapter ${ch1} verses ${v1} to ${v2}`;
        }
        return `${prefix}${toChineseChapterNumber(ch1)}章 ${v1} 節至 ${v2} 節`;
      }

      // Comma-separated verses: e.g. 1:12, 15
      if (v2CommaRaw !== undefined) {
        if (v2CommaRaw.length > 1 && v2CommaRaw.startsWith("0")) return fullMatch;
        const v2 = Number(v2CommaRaw);
        if (v2 < 1 || v2 > 176) return fullMatch;

        if (lang === "english") {
          return `${prefix}chapter ${ch1} verses ${v1} and ${v2}`;
        }
        return `${prefix}${toChineseChapterNumber(ch1)}章 ${v1}、${v2} 節`;
      }

      // Single verse: e.g. 3:16
      if (lang === "english") {
        return `${prefix}chapter ${ch1} verse ${v1}`;
      }
      return `${prefix}${toChineseChapterNumber(ch1)}章 ${v1} 節`;
    }
  );
}

/**
 * Full TTS sanitization pipeline:
 * 1. Strip HTML tags, comments, and entities
 * 2. Strip Markdown code blocks, links, images
 * 3. Format Bible verses (before stripping '-') if bibleMode is enabled
 * 4. Strip remaining Markdown symbols (#, *, _, -, >, ~, |)
 * 5. Normalize whitespace
 */
export function sanitizeTextForTts(rawText: string, options: TtsSanitizeOptions = {}): string {
  if (!rawText) return "";
  const {
    bibleMode = true,
    lang = "cantonese",
    codeBlockReplacement = " [Code Block] ",
  } = options;

  let text = stripHtmlForTts(rawText)
    .replace(/```[\s\S]*?```/g, codeBlockReplacement)
    .replace(/`([^`]+)`/g, "$1")
    .replace(/!\[.*?\]\(.*?\)/g, "")
    .replace(/\[([^\]]+)\]\(.*?\)/g, "$1");

  if (bibleMode) {
    text = formatBibleVersesForTts(text, lang);
  }

  return text
    .replace(/[#*_\->~|]/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n\n")
    .trim();
}
