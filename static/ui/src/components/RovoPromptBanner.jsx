import React, { useState } from 'react';
import { Bot, Check, Copy } from 'lucide-react';

const PROMPTS = [
  'Can we ship {version}?',
  'Who is the single-owner bus-factor risk in {version}?',
  'What evidence is missing before we release {version}?',
];

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (e) {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch (err) {
      ok = false;
    }
    document.body.removeChild(area);
    return ok;
  }
}

export default function RovoPromptBanner({ versionName }) {
  const [copied, setCopied] = useState(null);
  const name = versionName || 'our latest release';

  const copy = async (text, index) => {
    if (await copyText(text)) {
      setCopied(index);
      setTimeout(() => setCopied(null), 1600);
    }
  };

  return (
    <section className="card p-5" aria-label="Ask ShipGate Release Guardian in Rovo">
      <div className="flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-bg text-sky-fg">
          <Bot size={18} aria-hidden="true" />
        </span>
        <div>
          <h2 className="text-base font-bold">Ask the release guardian</h2>
          <p className="mt-0.5 max-w-prose text-sm text-mute">
            Open Rovo Chat from the top bar, choose ShipGate Release Guardian and paste a question. The agent only reads: the buttons on this page make the changes.
          </p>
        </div>
      </div>
      <ul className="mt-4 grid gap-2 md:grid-cols-3">
        {PROMPTS.map((tpl, i) => {
          const text = tpl.replace('{version}', name);
          return (
            <li key={tpl}>
              <button
                type="button"
                onClick={() => copy(text, i)}
                className="flex w-full items-center justify-between gap-3 rounded-xl border border-hairline bg-alabaster px-3 py-2.5 text-left text-sm font-medium hover:bg-[#f3f0ea]"
                aria-label={`Copy prompt: ${text}`}
              >
                <span>{text}</span>
                {copied === i ? <Check size={15} className="shrink-0 text-sage-fg" /> : <Copy size={15} className="shrink-0 text-mute" />}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
