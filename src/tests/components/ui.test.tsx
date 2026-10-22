import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StatusPill } from '@/components/ui/Pill';
import { ThemeToggle } from '@/components/ui/ThemeToggle';
import { Modal } from '@/components/ui/Modal';
import { ShipmentSearch } from '@/components/tracking/ShipmentSearch';
import { WorkflowStepper } from '@/components/ui/WorkflowStepper';

const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }), usePathname: () => '/' }));

beforeAll(() => {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  });
});
beforeEach(() => push.mockReset());

describe('ShipmentSearch', () => {
  it('asks for a tracking number when empty', async () => {
    render(<ShipmentSearch />);
    await userEvent.click(screen.getByRole('button', { name: /track/i }));
    expect(await screen.findByText('Enter a tracking number to continue.')).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });
  it('rejects malformed numbers', async () => {
    render(<ShipmentSearch />);
    await userEvent.type(screen.getByLabelText('Tracking number'), 'XY12');
    await userEvent.click(screen.getByRole('button', { name: /track/i }));
    expect(await screen.findByText(/start with AU followed by 6 digits/)).toBeInTheDocument();
  });
  it('normalises and navigates to the tracking page', async () => {
    render(<ShipmentSearch samples />);
    await userEvent.type(screen.getByLabelText('Tracking number'), ' au 938472 ');
    await userEvent.click(screen.getByRole('button', { name: /^track$/i }));
    expect(push).toHaveBeenCalledWith('/track/AU938472');
  });
  it('fills the field from a sample chip', async () => {
    render(<ShipmentSearch samples />);
    await userEvent.click(screen.getByRole('button', { name: 'AU938702' }));
    expect(screen.getByLabelText('Tracking number')).toHaveValue('AU938702');
  });
});

describe('ThemeToggle', () => {
  it('switches and remembers the theme', async () => {
    render(<ThemeToggle />);
    await userEvent.click(screen.getByRole('button', { name: 'Dark appearance' }));
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(localStorage.getItem('lr-theme')).toBe('dark');
    expect(screen.getByRole('button', { name: 'Dark appearance' })).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('primitives', () => {
  it('renders status labels and tones from the shared map', () => {
    render(<StatusPill kind="case" value="AWAITING_APPROVAL" />);
    expect(screen.getByText('Needs approval')).toHaveClass('pill', 'warn');
  });
  it('marks the current workflow step', () => {
    render(<WorkflowStepper label="Redelivery" steps={['A', 'B', 'C']} step={1} />);
    expect(screen.getByText('B').closest('li')).toHaveAttribute('aria-current', 'step');
  });
  it('closes a modal with Escape and labels it by its heading', async () => {
    const onClose = vi.fn();
    render(
      <Modal onClose={onClose} labelledBy="t">
        <h2 id="t">Title</h2>
        <button>OK</button>
      </Modal>,
    );
    expect(screen.getByRole('dialog', { name: 'Title' })).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalled();
  });
});
