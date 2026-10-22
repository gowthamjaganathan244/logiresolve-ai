/**
 * Demonstration policy library. In live mode these documents live in the private Knowledge Base
 * S3 bucket and are retrieved by Amazon Bedrock Knowledge Bases; the IDs stay the same so that
 * citations in cases and the audit trail remain stable.
 */
export interface PolicyDoc {
  title: string;
  source: string;
  outcome: string;
  /** Hours within which the customer must receive an update, when the policy sets one. */
  updateWithinH?: number;
  /** Short passage used for the simulated retrieval display. */
  excerpt: string;
  keywords: string[];
}

export const POLICIES = {
  'EXC-1.0': {
    title: 'Shipment on schedule',
    source: 'Exceptions Policy v3.2 §1.0',
    outcome: 'No action needed. Share live tracking.',
    excerpt: 'Where a shipment is moving within its service window, agents share live tracking and take no further action.',
    keywords: ['on time', 'eta', 'status'],
  },
  'EXC-4.1': {
    title: 'Express shipment with no scan for over 24 hours',
    source: 'Exceptions Policy v3.2 §4.1',
    outcome: 'Open a depot investigation at no charge and update the customer within 24 hours. Compensation is not automatic.',
    updateWithinH: 24,
    excerpt: 'An Express consignment without a scan event for more than 24 hours qualifies for a no-charge depot investigation.',
    keywords: ['express', 'scan', 'investigation'],
  },
  'EXC-4.2': {
    title: 'Standard shipment with no scan for over 48 hours',
    source: 'Exceptions Policy v3.2 §4.2',
    outcome: 'Open a depot investigation at no charge and update the customer within 24 hours.',
    updateWithinH: 24,
    excerpt: 'A Standard consignment without a scan event for more than 48 hours qualifies for a no-charge depot investigation.',
    keywords: ['standard', 'scan', 'investigation'],
  },
  'EXC-4.3': {
    title: 'Scan gap approaching the service limit',
    source: 'Exceptions Policy v3.2 §4.3',
    outcome: 'Not eligible for an investigation yet. Keep monitoring.',
    excerpt: 'Before the scan limit is reached, consignments are monitored. Investigations are not opened early.',
    keywords: ['scan', 'monitor'],
  },
  'EXC-4.4': {
    title: 'Carrier delay due to weather',
    source: 'Exceptions Policy v3.2 §4.4',
    outcome: 'Update the ETA and tell the customer. Weather delays are not compensated.',
    updateWithinH: 24,
    excerpt: 'Delays caused by weather holds are notified to the customer with a revised ETA and are not eligible for compensation.',
    keywords: ['weather', 'hold', 'sailing'],
  },
  'EXC-4.5': {
    title: 'Depot congestion',
    source: 'Exceptions Policy v3.2 §4.5',
    outcome: 'Prioritise the parcel in the sort and update the customer.',
    updateWithinH: 12,
    excerpt: 'Where a depot reports congestion, affected consignments are prioritised in the next sort and customers are notified.',
    keywords: ['congestion', 'depot', 'backlog'],
  },
  'EXC-6.1': {
    title: 'Parcel not received or not moving for 4+ days',
    source: 'Exceptions Policy v3.2 §6.1',
    outcome: 'Run a depot trace and check delivery evidence. Update the customer within 24 hours.',
    updateWithinH: 24,
    excerpt: 'Missing consignments are traced at the last known depot and proof of delivery is reviewed before any claim.',
    keywords: ['missing', 'lost', 'not received', 'trace'],
  },
  'EXC-6.2': {
    title: 'Missing parcel, trace exhausted',
    source: 'Exceptions Policy v3.2 §6.2',
    outcome: 'Escalate to depot investigations. Compensation needs a claims officer.',
    updateWithinH: 48,
    excerpt: 'If a depot trace finds no match, the case is escalated to investigations. A claims officer decides any compensation.',
    keywords: ['trace', 'investigations'],
  },
  'CLM-3.1': {
    title: 'Damage reported within 48 hours of delivery',
    source: 'Claims Policy v2.4 §3.1',
    outcome: 'Eligible to lodge a damage claim once photos are supplied. The claims team decides any payment.',
    updateWithinH: 48,
    excerpt: 'Damage reported within 48 hours of delivery, with photographs, may be lodged as a claim for review by the claims team.',
    keywords: ['damage', 'broken', 'photos'],
  },
  'CLM-3.3': {
    title: 'Damage reported more than 48 hours after delivery',
    source: 'Claims Policy v2.4 §3.3',
    outcome: 'A claims officer reviews before anything is lodged.',
    updateWithinH: 48,
    excerpt: 'Late damage reports are reviewed by a claims officer before a claim is lodged.',
    keywords: ['damage', 'late'],
  },
  'CLM-3.0': {
    title: 'Damage can only be reported after delivery',
    source: 'Claims Policy v2.4 §3.0',
    outcome: 'Report damage once the parcel is delivered.',
    excerpt: 'Damage claims require a completed delivery.',
    keywords: ['damage'],
  },
  'CLM-5.0': {
    title: 'Refund requests',
    source: 'Claims Policy v2.4 §5.0',
    outcome: 'Refunds are never approved automatically. A claims officer decides after review.',
    excerpt: 'No refund, credit or compensation is approved by automated systems. A claims officer decides after review.',
    keywords: ['refund', 'compensation', 'money'],
  },
  'DEL-2.3': {
    title: 'Incomplete delivery address',
    source: 'Delivery Policy v4.0 §2.3',
    outcome: 'Confirm the address with the receiver. No charge.',
    updateWithinH: 24,
    excerpt: 'Where an address fails validation, the receiver is asked to confirm it before the parcel is loaded for delivery.',
    keywords: ['address', 'unit'],
  },
  'DEL-2.5': {
    title: 'Address change before out for delivery',
    source: 'Delivery Policy v4.0 §2.5',
    outcome: 'Allowed once. An agent verifies the receiver before the change is applied.',
    updateWithinH: 4,
    excerpt: 'One address change is allowed before the parcel is out for delivery, after an agent verifies the receiver’s identity.',
    keywords: ['address', 'change'],
  },
  'DEL-2.6': {
    title: 'Address change after out for delivery',
    source: 'Delivery Policy v4.0 §2.6',
    outcome: 'Not possible once the parcel is on the van. Redelivery to a new address is available after an attempt.',
    excerpt: 'Once a parcel is out for delivery its address cannot be changed.',
    keywords: ['address', 'van'],
  },
  'DEL-5.0': {
    title: 'Redelivery before a delivery attempt',
    source: 'Delivery Policy v4.0 §5.0',
    outcome: 'Redelivery opens after the first attempt.',
    excerpt: 'Redelivery bookings are available only after a first delivery attempt.',
    keywords: ['redelivery'],
  },
  'DEL-5.1': {
    title: 'Free redelivery',
    source: 'Delivery Policy v4.0 §5.1',
    outcome: 'One free redelivery within 5 business days of the attempt.',
    excerpt:
      'Receivers may book one free redelivery on a business day within 5 business days of the first attempt, or collect from the depot.',
    keywords: ['redelivery', 'missed'],
  },
  'DEL-5.2': {
    title: 'Redelivery window expired',
    source: 'Delivery Policy v4.0 §5.2',
    outcome: 'The parcel returns to the depot for collection.',
    excerpt: 'After 5 business days the parcel is held at the depot for collection.',
    keywords: ['redelivery', 'expired'],
  },
  'DEL-7.0': {
    title: 'Return to sender',
    source: 'Delivery Policy v4.0 §7.0',
    outcome: 'Parcels that can’t be delivered or collected go back to the sender. The sender arranges any resend.',
    excerpt: 'Undeliverable consignments are returned to the sender, who may arrange a new consignment.',
    keywords: ['return', 'sender'],
  },
  'SVC-2.0': {
    title: 'Human support',
    source: 'Service Charter §2',
    outcome: 'Specialists reply within 4 business hours, 8am to 8pm AEDT, 7 days.',
    excerpt: 'Customers can ask for a person at any time. Specialists respond within 4 business hours, 8am–8pm AEDT, 7 days.',
    keywords: ['person', 'agent', 'human'],
  },
  'SEC-1.0': {
    title: 'Privacy and identity',
    source: 'Privacy Standard v1.3 §1.0',
    outcome: 'Shipment details are shared only with verified receivers. Other people’s information is never disclosed.',
    excerpt: 'Personal information about a consignment is disclosed only to a verified sender or receiver.',
    keywords: ['privacy', 'identity'],
  },
} as const satisfies Record<string, PolicyDoc>;

export type PolicyId = keyof typeof POLICIES;
