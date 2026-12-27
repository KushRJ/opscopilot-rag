/**
 * Bundled fictional demo data for Northwind Logistics.
 * Embedded as a JS module (not fetched) so the app also works from file://
 * and never makes a network request for its sample corpus.
 */

export const SOP_REFUNDS = `# Northwind Logistics — SOP: Refunds and Escalations (FICTIONAL DEMO DATA)

## 1. Refund approval matrix
- Support agents may approve refunds up to ₹5,000 without supervisor approval.
- Supervisors may approve refunds from ₹5,001 to ₹25,000.
- Refunds above ₹25,000 require Operations Manager approval.
- Refunds for damaged parcels require photo evidence uploaded to the ticket before approval at any amount.

## 2. Refund timelines
- Approved refunds are processed within 3 business days to the original payment method.
- Cash-on-delivery orders are refunded by bank transfer within 5 business days after bank details are verified.

## 3. Escalation SLAs
- Priority 1 (shipment lost, high-value goods over ₹50,000): first response within 1 hour, resolution plan within 4 hours.
- Priority 2 (damaged parcel, delayed beyond 3 days): first response within 4 business hours.
- Priority 3 (general queries): first response within 1 business day.

## 4. Goodwill credits
- Agents may issue goodwill shipping credits up to ₹500 for delays beyond the promised delivery date.
- Goodwill credits cannot be combined with a full refund for the same shipment.
`;

export const SOP_EXCEPTIONS = `# Northwind Logistics — SOP: Shipment Exceptions (FICTIONAL DEMO DATA)

## 1. Damaged parcels
- Ask the customer for photos of the outer packaging and the damaged item within 48 hours of delivery.
- If damage is confirmed, offer a replacement shipment first; offer a refund if the customer declines replacement.
- Log the damage code DMG-01 for packaging failure and DMG-02 for handling damage.

## 2. Lost shipments
- A shipment is declared lost if there is no tracking scan for 7 consecutive days.
- Once declared lost, the customer may choose a full refund or a free reshipment.
- High-value goods over ₹50,000 declared lost are automatically Priority 1 escalations.

## 3. Address changes
- Address changes are free before the shipment leaves the origin hub.
- After dispatch, an address change costs ₹199 and adds 1–2 days to delivery.
- Address changes are not possible once the shipment is out for delivery.
`;

export const RATE_CARD_CSV = `service,zone,weight_slab,price_inr,delivery_days
Standard,Zone A,0-1 kg,79,3-5
Standard,Zone A,1-3 kg,129,3-5
Standard,Zone A,3-5 kg,189,3-5
Standard,Zone B,0-1 kg,99,4-6
Standard,Zone B,1-3 kg,159,4-6
Standard,Zone B,3-5 kg,229,4-6
Express,Zone A,0-1 kg,149,1-2
Express,Zone A,1-3 kg,249,1-2
Express,Zone A,3-5 kg,349,1-2
Express,Zone B,0-1 kg,199,2-3
Express,Zone B,1-3 kg,299,2-3
Express,Zone B,3-5 kg,429,2-3
`;

export const SAMPLE_DOCUMENTS = [
  { id: "sop-refunds", name: "sop_refunds_and_escalations.md", text: SOP_REFUNDS },
  { id: "sop-exceptions", name: "sop_shipment_exceptions.md", text: SOP_EXCEPTIONS },
  { id: "rate-card", name: "rate_card.csv", text: RATE_CARD_CSV },
];

export const SUGGESTED_QUESTIONS = [
  "What's the Express delivery charge for a 2 kg parcel to Zone B?",
  "A customer wants a refund of ₹7,500 for a damaged parcel. Can I approve it myself?",
  "When is a shipment declared lost, and what can the customer choose?",
  "How much does an address change cost after dispatch?",
  "What is the Priority 1 escalation SLA?",
  "How long do approved refunds take to process?",
];

/** Bundled evaluation set (≥8 cases) for the in-app evaluation panel. */
export const EVAL_CASES = [
  {
    question: "What's the Express delivery charge for a 2 kg parcel to Zone B?",
    expectIncludes: "₹299",
  },
  {
    question: "How much is Standard delivery for a 4 kg parcel to Zone A?",
    expectIncludes: "₹189",
  },
  {
    question: "A customer wants a refund of ₹7,500 for a damaged parcel. Can I approve it myself?",
    expectIncludes: "supervisor",
  },
  {
    question: "When is a shipment declared lost, and what can the customer choose?",
    expectIncludes: "7 consecutive days",
  },
  {
    question: "How much does an address change cost after dispatch?",
    expectIncludes: "₹199",
  },
  {
    question: "What photos should I ask for when a parcel arrives damaged?",
    expectDoc: "sop_shipment_exceptions.md",
  },
  {
    question: "What is the first response time for a Priority 1 escalation?",
    expectIncludes: "1 hour",
  },
  {
    question: "How long do approved refunds take to process to the original payment method?",
    expectIncludes: "3 business days",
  },
  {
    question: "Can goodwill credits be combined with a full refund for the same shipment?",
    expectIncludes: "cannot be combined",
  },
  {
    question: "What's the CEO's home address?",
    shouldRefuse: true,
  },
  {
    question: "What is the weather forecast for Mars tomorrow?",
    shouldRefuse: true,
  },
];
