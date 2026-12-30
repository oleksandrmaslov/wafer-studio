// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { useState, type ReactNode } from "react";
import { ArrowLeft, Check, Copy } from "lucide-react";
import { Button } from "../view/kit";

export function Page({
  title,
  onBack,
  children,
}: {
  title: string;
  onBack: () => void;
  children: ReactNode;
}) {
  return (
    <div className="scroll setup">
      <section className="setup-way">
        <div className="setup-title">
          <Button
            square
            aria-label="All chatbots"
            title="Back"
            onClick={onBack}
          >
            <ArrowLeft size={18} aria-hidden="true" />
          </Button>
          <h3>{title}</h3>
        </div>
        {children}
      </section>
    </div>
  );
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const [isCopied, setCopied] = useState(false);
  return (
    <Button
      square
      aria-label={label}
      title={isCopied ? "Copied" : "Copy"}
      onClick={() =>
        void navigator.clipboard?.writeText(text).then(() => {
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1800);
        })
      }
    >
      {isCopied ? (
        <Check size={18} aria-hidden="true" />
      ) : (
        <Copy size={18} aria-hidden="true" />
      )}
    </Button>
  );
}

export const Code = ({ children }: { children: string }) => (
  <div className="setup-code">
    <pre>
      <code>{children}</code>
    </pre>
    <CopyButton text={children} label="Copy it" />
  </div>
);
