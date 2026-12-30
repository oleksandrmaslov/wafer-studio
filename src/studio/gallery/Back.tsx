// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { ArrowLeft } from "lucide-react";
import { Button } from "../view/kit";

export const Back = ({ onUse }: { onUse: () => void }) => (
  <div className="g-tools">
    <Button kind="tinted" className="g-back" onClick={onUse}>
      <ArrowLeft size={18} aria-hidden="true" />
      All layouts
    </Button>
  </div>
);
