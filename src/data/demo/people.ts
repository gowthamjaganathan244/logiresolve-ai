/** Fictional customers (contact details pre-masked, as a production read model would store them) and staff. */
import type { Customer, StaffMember } from '@/lib/domain/types';

const C = (name: string, email: string, phone: string, channel: string): Customer => ({ name, email, phone, channel });

export const CUSTOMERS: Record<string, Customer> = {
  'CUST-104': C('Priya Raman', 'priya.r@•••.com.au', '04•• ••• 482', 'Email'),
  'CUST-117': C('Grace Liu', 'grace.l@•••.com', '04•• ••• 239', 'Chat'),
  'CUST-122': C('Marcus Bell', 'm.bell@•••.com.au', '04•• ••• 774', 'Email'),
  'CUST-131': C('Aisha Rahman', 'aisha.r@•••.com', '04•• ••• 120', 'Email'),
  'CUST-139': C('Tom Fraser', 'tom.f@•••.com.au', '04•• ••• 667', 'SMS'),
  'CUST-142': C('Ruby Walsh', 'ruby.w@•••.com', '04•• ••• 551', 'SMS'),
  'CUST-150': C('Sophie Nguyen', 'sophie.n@•••.net', '04•• ••• 902', 'Phone'),
  'CUST-158': C('Liam O’Connor', 'l.oconnor@•••.com.au', '04•• ••• 318', 'Email'),
  'CUST-163': C('Daniel Kim', 'd.kim@•••.com', '04•• ••• 845', 'Email'),
  'CUST-171': C('Olivia Brooks', 'olivia.b@•••.com.au', '04•• ••• 093', 'SMS'),
  'CUST-176': C('Noah Williams', 'noah.w@•••.com', '04•• ••• 610', 'Email'),
  'CUST-180': C('Chloe Martin', 'chloe.m@•••.com.au', '04•• ••• 377', 'SMS'),
  'CUST-184': C('Jack Taylor', 'jack.t@•••.com', '04•• ••• 205', 'Email'),
  'CUST-188': C('Isla Thompson', 'isla.t@•••.com.au', '04•• ••• 958', 'Email'),
  'CUST-191': C('Ethan Morris', 'ethan.m@•••.com.au', '04•• ••• 731', 'Email'),
  'CUST-194': C('Zoe Anderson', 'zoe.a@•••.com', '04•• ••• 164', 'SMS'),
  'CUST-197': C('Harper Clarke', 'harper.c@•••.net', '04•• ••• 489', 'Phone'),
  'CUST-199': C('Lucas Wright', 'lucas.w@•••.com.au', '04•• ••• 302', 'Email'),
  'CUST-202': C('Amelia Scott', 'amelia.s@•••.com', '04•• ••• 857', 'SMS'),
  'CUST-205': C('Oscar Bennett', 'oscar.b@•••.com.au', '04•• ••• 615', 'Email'),
  'CUST-208': C('Mia Robinson', 'mia.r@•••.com', '04•• ••• 244', 'Chat'),
  'CUST-211': C('Henry Lewis', 'henry.l@•••.com.au', '04•• ••• 970', 'Phone'),
  'CUST-214': C('Ava Mitchell', 'ava.m@•••.com', '04•• ••• 136', 'Email'),
  'CUST-217': C('Leo Harris', 'leo.h@•••.com.au', '04•• ••• 528', 'Chat'),
  'CUST-220': C('Grace Kelly', 'grace.k@•••.net', '04•• ••• 381', 'Email'),
};

export const STAFF: StaffMember[] = [
  { id: 'AG-01', name: 'Jordan Lee', role: 'agent' },
  { id: 'AG-02', name: 'Mei Chen', role: 'agent' },
  { id: 'AG-03', name: 'Arjun Patel', role: 'agent' },
  { id: 'LD-01', name: 'Hannah Park', role: 'lead' },
  { id: 'AD-01', name: 'Sam Okafor', role: 'admin' },
];
