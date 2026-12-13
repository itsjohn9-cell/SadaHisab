import { describe, it, expect } from 'vitest';
import { parseExtractedReceiptText } from '../billScanner';

describe('Receipt OCR Parser (Tuned for UAE Food & PK Bank EFT)', () => {
  it('parses Smiles Food integer AED 36 order confirmation accurately', () => {
    const raw =
      'Smiles Food: Order confirmation 4th December 2026 Hi Mohammad Jhone, Your order has been confirmed by Wejdan Shawarma & Grills ! Order ID: SMHD120420260034238971 Zinger Chicken With Cheese Fries AED 36 Total before discount';
    const res = parseExtractedReceiptText(raw, 'LOCAL_OCR');
    expect(res.currency).toBe('AED');
    expect(res.totalAmount).toBe(36);
    expect(res.category).toBe('Food & Dining');
    expect(res.merchant).toContain('Wejdan Shawarma & Grills');
  });

  it('parses Al Habib EFT sent to Shaukat accurately', () => {
    const raw = 'PKR 3,500.00 sent to SHAUKAT KHANUM on 07 Dec 2026';
    const res = parseExtractedReceiptText(raw, 'LOCAL_OCR');
    expect(res.currency).toBe('PKR');
    expect(res.totalAmount).toBe(3500);
    expect(res.category).toBe('Donation & Welfare');
    expect(res.merchant).toBe('Shaukat Khanum');
  });
});
