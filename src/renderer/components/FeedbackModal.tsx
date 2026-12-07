import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  Mail,
  ImagePlus,
  Trash2,
  Copy,
  Check,
  MessageSquarePlus,
  Info,
} from 'lucide-react';

interface FeedbackModalProps {
  isOpen: boolean;
  onClose: () => void;
  appVersion?: string;
}

const DEV_EMAIL_STORAGE_KEY = 'mdiff_dev_email';
const DEV_CC_STORAGE_KEY = 'mdiff_dev_cc_email';
const DEFAULT_DEV_EMAIL = 'anurag.nair@mavenir.com';

export const FeedbackModal: React.FC<FeedbackModalProps> = ({
  isOpen,
  onClose,
  appVersion = '10.5',
}) => {
  const [devEmail, setDevEmail] = useState<string>(() => {
    try {
      return localStorage.getItem(DEV_EMAIL_STORAGE_KEY) || DEFAULT_DEV_EMAIL;
    } catch {
      return DEFAULT_DEV_EMAIL;
    }
  });
  const [additionalCc, setAdditionalCc] = useState<string>(() => {
    try {
      return localStorage.getItem(DEV_CC_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [category, setCategory] = useState<'Bug / Error' | 'Improvement / Feature' | 'Question'>(
    'Improvement / Feature',
  );
  const [summary, setSummary] = useState('');
  const [details, setDetails] = useState('');
  const [screenshotDataUrl, setScreenshotDataUrl] = useState<string | null>(null);
  const [screenshotBlob, setScreenshotBlob] = useState<Blob | null>(null);
  const [copiedImage, setCopiedImage] = useState(false);
  const [copiedText, setCopiedText] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [mailSentNotice, setMailSentNotice] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (blob) {
            e.preventDefault();
            attachImageBlob(blob);
            break;
          }
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [isOpen]);

  if (!isOpen) return null;

  const attachImageBlob = (blob: Blob) => {
    setScreenshotBlob(blob);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setScreenshotDataUrl(reader.result);
      }
    };
    reader.readAsDataURL(blob);
  };

  const handleSaveEmail = (val: string) => {
    setDevEmail(val);
    setEmailError(null);
    try {
      localStorage.setItem(DEV_EMAIL_STORAGE_KEY, val);
    } catch {
      // ignore storage quota errors
    }
  };

  const handleSaveCc = (val: string) => {
    setAdditionalCc(val);
    try {
      localStorage.setItem(DEV_CC_STORAGE_KEY, val);
    } catch {
      // ignore storage quota errors
    }
  };

  const copyScreenshotToClipboard = async (): Promise<boolean> => {
    if (!screenshotBlob || typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
      return false;
    }
    try {
      const pngBlob =
        screenshotBlob.type === 'image/png'
          ? screenshotBlob
          : await convertBlobToPng(screenshotBlob);
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
      setCopiedImage(true);
      setTimeout(() => setCopiedImage(false), 2500);
      return true;
    } catch {
      return false;
    }
  };

  const escapeHtml = (str: string) =>
    str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/\n/g, '<br/>');

  const buildHtmlEmailBody = () => {
    const platform =
      typeof navigator !== 'undefined' ? navigator.platform || 'Desktop/Web' : 'Desktop/Web';
    const timestamp = new Date().toLocaleString();
    const badgeColor =
      category === 'Bug / Error'
        ? '#dc2626'
        : category === 'Improvement / Feature'
          ? '#4f46e5'
          : '#0284c7';

    return `
      <div style="font-family:Segoe UI,Arial,sans-serif;max-width:680px;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;color:#0f172a;">
        <div style="background:#1e293b;color:#ffffff;padding:14px 20px;">
          <div style="font-size:16px;font-weight:700;">mDiff v${escapeHtml(appVersion)} — User Feedback Report</div>
          <div style="font-size:12px;color:#cbd5e1;margin-top:2px;">Submitted: ${escapeHtml(timestamp)}</div>
        </div>
        <div style="padding:18px 20px;background:#ffffff;">
          <table style="width:100%;border-collapse:collapse;font-size:13px;margin-bottom:16px;">
            <tr>
              <td style="padding:6px 10px;background:#f8fafc;border:1px solid #e2e8f0;font-weight:700;width:140px;">Category</td>
              <td style="padding:6px 10px;border:1px solid #e2e8f0;"><span style="display:inline-block;padding:2px 8px;border-radius:4px;background:${badgeColor};color:#ffffff;font-weight:700;font-size:12px;">${escapeHtml(category)}</span></td>
            </tr>
            <tr>
              <td style="padding:6px 10px;background:#f8fafc;border:1px solid #e2e8f0;font-weight:700;">Summary</td>
              <td style="padding:6px 10px;border:1px solid #e2e8f0;font-weight:700;">${escapeHtml(summary.trim() || 'User Feedback')}</td>
            </tr>
            <tr>
              <td style="padding:6px 10px;background:#f8fafc;border:1px solid #e2e8f0;font-weight:700;">App Version</td>
              <td style="padding:6px 10px;border:1px solid #e2e8f0;"><b>mDiff v${escapeHtml(appVersion)}</b> (${escapeHtml(platform)})</td>
            </tr>
          </table>
          <div style="font-size:13px;font-weight:700;color:#334155;margin-bottom:6px;text-transform:uppercase;">Issue / Improvement Details</div>
          <div style="padding:12px 14px;background:#f8fafc;border-left:4px solid #4f46e5;border-radius:4px;font-size:13px;line-height:1.5;">
            ${escapeHtml(details.trim() || '(No additional details provided)')}
          </div>
          ${
            screenshotDataUrl
              ? `<div style="margin-top:16px;"><div style="font-size:13px;font-weight:700;color:#334155;margin-bottom:6px;">ATTACHED SCREENSHOT</div><img src="__MDIFF_CID_SCREENSHOT__" style="max-width:100%;border:1px solid #cbd5e1;border-radius:6px;" /></div>`
              : ''
          }
        </div>
      </div>
    `;
  };

  const buildEmailBody = () => {
    const platform =
      typeof navigator !== 'undefined' ? navigator.platform || 'Desktop/Web' : 'Desktop/Web';
    const timestamp = new Date().toLocaleString();
    const lines = [
      `==================================================`,
      `  mDiff v${appVersion} — USER FEEDBACK & ISSUE REPORT`,
      `==================================================`,
      `• Category   : ${category}`,
      `• Summary    : ${summary.trim() || 'User Feedback'}`,
      `• Version    : mDiff v${appVersion}`,
      `• Platform   : ${platform}`,
      `• Timestamp  : ${timestamp}`,
      ``,
      `DETAILS:`,
      `--------------------------------------------------`,
      details.trim() || '(No additional details provided)',
      `--------------------------------------------------`,
      ``,
    ];
    if (screenshotDataUrl) {
      lines.push('[Screenshot copied to clipboard — press Ctrl+V here to paste]');
    }
    return lines.join('\n');
  };

  const handleSendViaEmail = async () => {
    const recipient = devEmail.trim() || DEFAULT_DEV_EMAIL;
    if (!recipient.includes('@')) {
      setEmailError('Please enter a valid primary developer email address.');
      return;
    }

    setIsSending(true);
    setMailSentNotice(null);
    const subject = `[mDiff v${appVersion}] ${category}: ${summary.trim() || 'User Feedback'}`;
    const cc = additionalCc.trim();

    try {
      // On Windows Desktop with Outlook installed, send rich HTML + embedded screenshot directly!
      if (window.diffxAPI?.sendFeedbackEmail) {
        const res = await window.diffxAPI.sendFeedbackEmail({
          to: recipient,
          cc: cc || undefined,
          subject,
          htmlBody: buildHtmlEmailBody(),
          screenshotBase64: screenshotDataUrl || undefined,
        });
        if (res.sent) {
          setMailSentNotice(
            `Sent formatted email directly via Outlook to ${recipient}${cc ? ` (CC: ${cc})` : ''}!`,
          );
          return;
        }
      }

      // Fallback for Web / macOS / systems without Outlook COM: copy screenshot + open mailto:
      if (screenshotBlob) {
        await copyScreenshotToClipboard();
      }
      const body = buildEmailBody();
      const ccParam = cc ? `&cc=${encodeURIComponent(cc)}` : '';
      const mailtoUrl = `mailto:${encodeURIComponent(recipient)}?subject=${encodeURIComponent(subject)}${ccParam}&body=${encodeURIComponent(body)}`;

      let opened = false;
      if (window.diffxAPI?.openExternalUrl) {
        opened = await window.diffxAPI.openExternalUrl(mailtoUrl);
      }
      if (!opened) {
        const a = document.createElement('a');
        a.href = mailtoUrl;
        a.style.display = 'none';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      }
      setMailSentNotice(
        screenshotBlob
          ? `Opened mail draft to ${recipient}. Screenshot copied — press Ctrl+V inside your email and click Send.`
          : `Opened mail draft to ${recipient}. Review and click Send in your mail client.`,
      );
    } finally {
      setIsSending(false);
    }
  };

  const handleCopyFullReport = async () => {
    const subject = `[mDiff v${appVersion}] ${category}: ${summary.trim() || 'User Feedback'}`;
    const ccLine = additionalCc.trim() ? `Cc: ${additionalCc.trim()}\n` : '';
    await navigator.clipboard.writeText(`To: ${devEmail.trim() || DEFAULT_DEV_EMAIL}\n${ccLine}Subject: ${subject}\n\n${buildEmailBody()}`);
    setCopiedText(true);
    setTimeout(() => setCopiedText(false), 2000);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
      <div className="w-full max-w-xl bg-white dark:bg-[#252526] border border-neutral-200 dark:border-neutral-700 rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-[#2c2c2e]">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-indigo-100 dark:bg-indigo-900/40 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
              <MessageSquarePlus className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                Report Issue / Feedback to Developer
              </h2>
              <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                Paste a screenshot (Ctrl+V) and send directly to email instead of cluttering Teams chat
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-md text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 hover:bg-neutral-200/60 dark:hover:bg-neutral-700/60 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 overflow-y-auto text-xs">
          {/* Developer Email & Additional Recipients */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="font-medium text-neutral-700 dark:text-neutral-300">
                  To (Main Developer)
                </label>
                {devEmail.trim() !== DEFAULT_DEV_EMAIL && (
                  <button
                    type="button"
                    onClick={() => handleSaveEmail(DEFAULT_DEV_EMAIL)}
                    className="text-[10px] text-indigo-600 dark:text-indigo-400 hover:underline"
                  >
                    Reset default
                  </button>
                )}
              </div>
              <input
                type="email"
                value={devEmail}
                onChange={(e) => handleSaveEmail(e.target.value)}
                placeholder={DEFAULT_DEV_EMAIL}
                className="w-full px-3 py-2 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#1e1e1e] text-neutral-900 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              {emailError && (
                <p className="mt-1 text-[11px] text-rose-600 dark:text-rose-400">{emailError}</p>
              )}
            </div>
            <div>
              <label className="block font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                Additional Recipients (Optional CC)
              </label>
              <input
                type="text"
                value={additionalCc}
                onChange={(e) => handleSaveCc(e.target.value)}
                placeholder="xxxxxx.xxxxxx@mavenir.com"
                className="w-full px-3 py-2 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#1e1e1e] text-neutral-900 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          {/* Category & Title */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                Type
              </label>
              <select
                value={category}
                onChange={(e) =>
                  setCategory(
                    e.target.value as 'Bug / Error' | 'Improvement / Feature' | 'Question',
                  )
                }
                className="w-full px-2.5 py-2 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#1e1e1e] text-neutral-900 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="Improvement / Feature">Improvement / Feature</option>
                <option value="Bug / Error">Bug / Error</option>
                <option value="Question">Question</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                Short Summary
              </label>
              <input
                type="text"
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                placeholder="e.g., Add shortcut or fix alignment on large XML..."
                className="w-full px-3 py-2 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#1e1e1e] text-neutral-900 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          {/* Description */}
          <div>
            <label className="block font-medium text-neutral-700 dark:text-neutral-300 mb-1">
              Message / Steps to Reproduce
            </label>
            <textarea
              rows={4}
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              placeholder="Describe the issue or improvement you need..."
              className="w-full px-3 py-2 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#1e1e1e] text-neutral-900 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-y"
            />
          </div>

          {/* Screenshot Paste / Upload Box */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="font-medium text-neutral-700 dark:text-neutral-300">
                Screenshot (Optional — press Ctrl+V anywhere here to paste)
              </label>
              {screenshotDataUrl && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={copyScreenshotToClipboard}
                    className="inline-flex items-center gap-1 text-[11px] text-indigo-600 dark:text-indigo-400 hover:underline"
                  >
                    {copiedImage ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    {copiedImage ? 'Screenshot Copied!' : 'Copy Screenshot'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setScreenshotDataUrl(null);
                      setScreenshotBlob(null);
                    }}
                    className="inline-flex items-center gap-1 text-[11px] text-rose-600 dark:text-rose-400 hover:underline"
                  >
                    <Trash2 className="w-3 h-3" />
                    Remove
                  </button>
                </div>
              )}
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) attachImageBlob(file);
                e.target.value = '';
              }}
            />

            {screenshotDataUrl ? (
              <div className="rounded-lg border border-neutral-200 dark:border-neutral-700 bg-neutral-100 dark:bg-neutral-900 p-2 flex justify-center">
                <img
                  src={screenshotDataUrl}
                  alt="Attached screenshot preview"
                  className="max-h-48 rounded object-contain"
                />
              </div>
            ) : (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full py-5 px-4 rounded-lg border-2 border-dashed border-neutral-300 dark:border-neutral-700 hover:border-indigo-400 dark:hover:border-indigo-500 bg-neutral-50 dark:bg-[#1e1e1e] text-neutral-500 dark:text-neutral-400 flex flex-col items-center justify-center gap-1.5 transition-colors"
              >
                <ImagePlus className="w-5 h-5 text-indigo-500" />
                <span className="font-medium text-neutral-700 dark:text-neutral-300">
                  Press Ctrl+V to paste a screenshot, or click to attach an image
                </span>
                <span className="text-[11px]">PNG, JPG, GIF supported</span>
              </button>
            )}
          </div>

          {mailSentNotice && (
            <div className="px-3 py-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 text-[11px] font-medium">
              {mailSentNotice}
            </div>
          )}

          <div className="flex items-start gap-2 px-3 py-2 rounded-lg bg-indigo-50 dark:bg-indigo-950/30 text-indigo-800 dark:text-indigo-300 text-[11px]">
            <Info className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Clicking <strong>Send via Email</strong> opens your mail client with the report
              pre-filled and copies your screenshot to the clipboard so you can paste it (`Ctrl+V`)
              directly into the email.
            </span>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-5 py-3 border-t border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-[#2c2c2e]">
          <button
            type="button"
            onClick={handleCopyFullReport}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-neutral-300 dark:border-neutral-600 text-neutral-700 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-700 transition-colors"
          >
            {copiedText ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
            {copiedText ? 'Copied Report' : 'Copy Email Text'}
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 text-xs font-medium text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSendViaEmail}
              disabled={isSending}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold rounded-md bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white shadow-sm transition-colors"
            >
              <Mail className="w-3.5 h-3.5" />
              {isSending ? 'Sending...' : 'Send via Email'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

async function convertBlobToPng(blob: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return blob;
  ctx.drawImage(bitmap, 0, 0);
  return await new Promise<Blob>((resolve) => {
    canvas.toBlob((out) => resolve(out || blob), 'image/png');
  });
}
