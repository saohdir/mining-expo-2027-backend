import {z} from "zod";

/** Fields of an invoice that Finance prepared outside the system. */
export const invoiceNumber = z.string().trim().min(3).max(60).refine(v => !/^(DRAFT-|IMDX\/\d{4}\/\d+$)/i.test(v), "This number is reserved for invoices created by the system. Use the number on your invoice.");
export const wholeRupiah = z.string().regex(/^[1-9]\d{0,14}$/, "Enter the invoice total in whole rupiah.");
