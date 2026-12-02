"use client";

import { useCallback, type KeyboardEvent } from "react";
import { useBuilder } from "@/stores/builderStore";

/**
 * Keyboard control for a bouquet view (3D wrapper, 2D SVG): arrows move the slot cursor among relevant
 * slots (valid slots for the selected flower, otherwise all), Enter/Space places or selects, Delete /
 * Backspace removes, Escape clears the selection.
 */
export function useSlotKeyboard() {
  return useCallback((e: KeyboardEvent) => {
    const s = useBuilder.getState();
    switch (e.key) {
      case "ArrowRight":
      case "ArrowDown":
        s.moveCursor(1);
        break;
      case "ArrowLeft":
      case "ArrowUp":
        s.moveCursor(-1);
        break;
      case "Home":
        s.setHovered(null);
        s.moveCursor(1);
        break;
      case "Enter":
      case " ":
        if (!s.hoveredSlotId) s.moveCursor(1);
        else s.activateSlot(s.hoveredSlotId);
        break;
      case "Delete":
      case "Backspace": {
        const target = s.selectedSlotId ?? s.hoveredSlotId;
        if (target) s.remove(target);
        break;
      }
      case "Escape":
        s.selectFlower(null);
        s.selectSlot(null);
        break;
      default:
        return;
    }
    e.preventDefault();
  }, []);
}
