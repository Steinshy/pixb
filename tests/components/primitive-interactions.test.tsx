// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import React from 'react';
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  Avatar,
  Button,
  Checkbox,
  Input,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  Slider,
  useDisclosure,
  ToastProvider,
  addToast,
} from '@/components/ui/primitives';
import { Textarea } from '@/components/ui/Textarea';
import { NumberInput } from '@/components/ui/NumberInput';
import { PasswordField } from '@/components/ui/PasswordField';
import { Switch } from '@/components/ui/Switch';
vi.mock('next-intl', () => ({
  useLocale: () => 'en',
  useTranslations: () => (key: string) => key,
}));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
describe('shared primitive interactions', () => {
  it('exposes and changes switch state while respecting disabled state', () => {
    const change = vi.fn();
    const { rerender } = render(
      <Switch aria-label="Sharing" isSelected={false} onValueChange={change} />,
    );
    const control = screen.getByRole('switch', { name: 'Sharing' });
    expect(control).not.toBeChecked();
    fireEvent.click(control);
    expect(change).toHaveBeenCalledWith(true);
    rerender(<Switch aria-label="Sharing" isSelected isDisabled onValueChange={change} />);
    expect(control).toBeChecked();
    expect(control).toBeDisabled();
    fireEvent.click(control);
    expect(change).toHaveBeenCalledOnce();
  });
  it('leaves the switch as it is when its click is cancelled', () => {
    const change = vi.fn();
    render(
      <Switch
        isSelected={false}
        onValueChange={change}
        aria-label="Downloads"
        onClick={(event) => event.preventDefault()}
      />,
    );
    fireEvent.click(screen.getByRole('switch'));
    expect(change).not.toHaveBeenCalled();
  });
  it('renders icon-only children and alternate loading content', () => {
    const { rerender } = render(
      <Button isIconOnly aria-label="Add">
        +
      </Button>,
    );
    expect(screen.getByRole('button', { name: 'Add' })).toHaveTextContent('+');
    rerender(<Button isLoading>Saving</Button>);
    expect(screen.getByRole('button')).toHaveTextContent('Saving');
  });
  it('supports default slider limits, numeric display and array update payloads', () => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    const change = vi.fn();
    const { rerender } = render(
      <Slider getValue={(value) => `Value ${value}`} onChange={change} />,
    );
    expect(screen.getByText('Value 0')).toBeVisible();
    expect(screen.getByRole('slider')).toHaveAttribute('aria-valuemax', '100');
    fireEvent.keyDown(screen.getByRole('slider'), { key: 'ArrowRight' });
    expect(change).toHaveBeenCalledWith(1);
    rerender(<Slider value={[10, 30]} defaultValue={[10, 30]} onChange={change} />);
    fireEvent.keyDown(screen.getByRole('slider'), { key: 'ArrowRight' });
    expect(change).toHaveBeenLastCalledWith([11, 30]);
  });
  it('calls click before press and respects cancellation and disabled/loading states', () => {
    const click = vi.fn(),
      press = vi.fn();
    const { rerender } = render(
      <Button onClick={click} onPress={press} startContent="before" endContent="after">
        save
      </Button>,
    );
    fireEvent.click(screen.getByRole('button'));
    expect(click).toHaveBeenCalledOnce();
    expect(press).toHaveBeenCalledOnce();
    rerender(
      <Button onClick={(e) => e.preventDefault()} onPress={press}>
        save
      </Button>,
    );
    fireEvent.click(screen.getByRole('button'));
    expect(press).toHaveBeenCalledOnce();
    rerender(
      <Button isLoading isIconOnly aria-label="Save" onPress={press}>
        save
      </Button>,
    );
    expect(screen.getByRole('button')).toBeDisabled();
    expect(screen.getByRole('button')).toHaveAttribute('aria-busy', 'true');
    fireEvent.click(screen.getByRole('button'));
    expect(press).toHaveBeenCalledOnce();
    rerender(
      <Button isDisabled onPress={press}>
        save
      </Button>,
    );
    expect(screen.getByRole('button')).toBeDisabled();
  });
  it('renders every button through the shared PixB looks', () => {
    render(
      <>
        <Button>Cancel</Button>
        <Button color="primary" fullWidth>
          Save
        </Button>
        <Button color="danger">Disable</Button>
        <Button isIconOnly color="danger" aria-label="Remove" className="-mr-2">
          x
        </Button>
      </>,
    );
    const cancel = screen.getByRole('button', { name: 'Cancel' });
    expect(cancel).toHaveClass('button');
    expect(cancel).not.toHaveClass('primary-button');
    expect(cancel).toHaveAttribute('type', 'button');
    expect(screen.getByRole('button', { name: 'Save' })).toHaveClass(
      'button primary-button w-full',
    );
    expect(screen.getByRole('button', { name: 'Disable' })).toHaveClass('button danger-button');
    const remove = screen.getByRole('button', { name: 'Remove' });
    expect(remove).toHaveClass('icon-button danger-button -mr-2');
    expect(remove).not.toHaveClass('button');
  });
  it('falls back after image failure, retries changed sources, and handles loading avatars', () => {
    const press = vi.fn();
    const { rerender } = render(<Avatar src="/one.png" name="Ada" onPress={press} />);
    fireEvent.click(screen.getByRole('img'));
    expect(press).toHaveBeenCalledOnce();
    fireEvent.error(screen.getByRole('img'));
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    rerender(<Avatar src="/two.png" />);
    expect(screen.getByAltText('')).toHaveAttribute('src', '/two.png');
    rerender(<Avatar isLoading spinner={<span>loading avatar</span>} />);
    expect(screen.getByText('loading avatar')).toBeVisible();
    rerender(<Avatar isLoading />);
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });
  it('exposes input descriptions, validation, labels, and both change callbacks', () => {
    const change = vi.fn(),
      value = vi.fn();
    const { rerender } = render(
      <Input
        label="Name"
        description="Public name"
        onChange={change}
        onValueChange={value}
        isRequired
      />,
    );
    const input = screen.getByLabelText('Name');
    expect(input.parentElement).toHaveClass('pixb-field-control');
    expect(input).toBeRequired();
    expect(input).toHaveAccessibleDescription('Public name');
    fireEvent.change(input, { target: { value: 'Ada' } });
    expect(change).toHaveBeenCalledOnce();
    expect(value).toHaveBeenCalledWith('Ada');
    rerender(<Input label="Name" color="danger" errorMessage="Required" isDisabled isReadOnly />);
    expect(screen.getByLabelText('Name')).toBeInvalid();
    expect(screen.getByLabelText('Name')).toBeDisabled();
    expect(screen.getByLabelText('Name')).toHaveAttribute('readonly');
    expect(screen.getByLabelText('Name')).toHaveAccessibleDescription('Required');
  });
  it('exposes textarea help, validation, and value changes', () => {
    const change = vi.fn(),
      value = vi.fn();
    const { rerender } = render(
      <Textarea
        label="Message"
        description="Optional note"
        onChange={change}
        onValueChange={value}
      />,
    );
    const textarea = screen.getByLabelText('Message');
    expect(textarea).toHaveClass('pixb-field-control');
    expect(textarea.className).not.toContain('focus:outline');
    expect(textarea).toHaveAccessibleDescription('Optional note');
    fireEvent.change(textarea, { target: { value: 'Hello' } });
    expect(change).toHaveBeenCalledOnce();
    expect(value).toHaveBeenCalledWith('Hello');
    rerender(<Textarea label="Message" errorMessage="Too long" isInvalid isDisabled />);
    expect(screen.getByLabelText('Message')).toBeInvalid();
    expect(screen.getByLabelText('Message')).toBeDisabled();
    expect(screen.getByLabelText('Message')).toHaveAccessibleDescription('Too long');
  });
  it('describes a textarea only when there is something to say', () => {
    const { rerender } = render(<Textarea aria-label="Note" />);
    expect(screen.getByLabelText('Note')).not.toHaveAttribute('aria-describedby');
    rerender(<Textarea aria-label="Note" aria-describedby="outside" />);
    expect(screen.getByLabelText('Note')).toHaveAttribute('aria-describedby', 'outside');
  });
  it('rings the whole field, never the input or trigger inside it', () => {
    const css = readFileSync('styles/interactions.css', 'utf8');
    expect(css).toContain(
      ':where(.pixb-field-control):has(> :is(input, textarea, button[data-field-trigger]):focus-visible)',
    );
    expect(css).toMatch(
      /\.pixb-field-control > :is\(input, textarea, button\[data-field-trigger\]\):focus \{\s*outline: none;/,
    );
    expect(css).not.toContain('data-focus-modality');
  });
  it('draws the upload button ring above its storage fill, flush with the edge', () => {
    const css = readFileSync('styles/interactions.css', 'utf8');
    const overlay = css.match(/:where\(([^{}]*)\)::after \{\s*content: '';/)?.[1];
    expect(overlay).toContain(".upload-button[data-limited='true']");
    const button = readFileSync('components/shelf/StorageUsage.module.css', 'utf8');
    expect(button).toMatch(/\.liquidButton\[data-limited='true'\] \{\s*border: 0;/);
  });
  it('clears every resting border while the ring shows', () => {
    const css = readFileSync('styles/interactions.css', 'utf8');
    const rings = css.match(/--ring: var\(--state-ring\);\s*border-color: [^;]+;/g) ?? [];
    expect(rings).toHaveLength(3);
    // Without !important, any border set with a stronger selector stays under the ring.
    for (const ring of rings) expect(ring).toContain('transparent !important');
  });
  it('gives a photo tile and its checkbox one ring each', () => {
    const css = readFileSync('styles/interactions.css', 'utf8');
    // The tile's overlay carries the ring, so the photo button drops the browser's own outline.
    expect(css).toMatch(/\.picture-open:focus \{\s*outline: none;/);
    // Only small screens draw the checkbox box on ::before; elsewhere its own ring must show.
    const beforeSmallScreens = css.slice(0, css.indexOf('@media (max-width: 700px)'));
    expect(beforeSmallScreens).not.toMatch(
      /\.library-gallery \.select-file[^{}]*\{\s*outline-color: transparent;/,
    );
  });
  it('lets the shared password field fill its form row', () => {
    render(<PasswordField label="Password" />);
    expect(screen.getByLabelText('Password').closest('.password-field')).toHaveClass('w-full');
  });
  it('uses the shared field surface for number controls and clamps step buttons', () => {
    function Harness() {
      const [value, setValue] = React.useState('2');
      return <NumberInput label="Copies" min={1} max={3} value={value} onValueChange={setValue} />;
    }
    render(<Harness />);
    const input = screen.getByRole('spinbutton', { name: 'Copies' });
    expect(input.parentElement).toHaveClass('pixb-field-control');
    fireEvent.click(screen.getByRole('button', { name: 'increase' }));
    expect(input).toHaveValue(3);
    fireEvent.click(screen.getByRole('button', { name: 'increase' }));
    expect(input).toHaveValue(3);
    fireEvent.click(screen.getByRole('button', { name: 'decrease' }));
    expect(input).toHaveValue(2);
  });
  it('steps by one when any number is allowed', () => {
    const change = vi.fn();
    render(<NumberInput aria-label="Size" step="any" defaultValue="1.5" onValueChange={change} />);
    fireEvent.click(screen.getAllByRole('button').at(-1)!);
    expect(change).toHaveBeenCalledWith('2.5');
  });
  it('clamps number steppers, supports empty values, and disables their actions', () => {
    const ref = React.createRef<HTMLInputElement>();
    const value = vi.fn();
    const { rerender } = render(
      <NumberInput
        ref={ref}
        aria-label="Amount"
        min={-1}
        max={1}
        step={0.5}
        defaultValue=""
        onValueChange={value}
        endContent={<span>unit</span>}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'increase' }));
    expect(value).toHaveBeenLastCalledWith('-1');
    expect(ref.current).toHaveValue(-1);
    fireEvent.click(screen.getByRole('button', { name: 'decrease' }));
    expect(value).toHaveBeenLastCalledWith('-1');
    expect(screen.getByText('unit')).toBeVisible();
    rerender(<NumberInput aria-label="Amount" step="any" isDisabled />);
    expect(screen.getByRole('button', { name: 'increase' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'decrease' })).toBeDisabled();
    rerender(<NumberInput aria-label="Amount" isReadOnly />);
    expect(screen.getByRole('button', { name: 'increase' })).toBeDisabled();
  });
  it('handles unbounded number steppers, invalid bounds, and callback refs', () => {
    let node: HTMLInputElement | null = null;
    const value = vi.fn();
    const { rerender } = render(
      <NumberInput
        ref={(current) => {
          node = current;
        }}
        aria-label="Amount"
        min="invalid"
        max="invalid"
        defaultValue=""
        onValueChange={value}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'increase' }));
    expect(value).toHaveBeenLastCalledWith('0');
    expect(node).toHaveValue(0);
    rerender(<NumberInput aria-label="Amount" defaultValue="" />);
    const input = screen.getByRole('spinbutton', { name: 'Amount' });
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'decrease' }));
    expect(input).toHaveValue(0);
  });
  it('updates checkboxes in both directions and forwards click notifications', () => {
    const value = vi.fn(),
      change = vi.fn();
    render(
      <Checkbox onValueChange={value} onChange={change}>
        Remember
      </Checkbox>,
    );
    const checkbox = screen.getByRole('checkbox');
    fireEvent.click(checkbox);
    fireEvent.click(checkbox);
    expect(value.mock.calls).toEqual([[true], [false]]);
    expect(change).toHaveBeenCalledTimes(2);
  });
  it('normalizes numeric slider values and keyboard updates with legacy min/max aliases', () => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    const change = vi.fn(),
      commit = vi.fn();
    const { rerender } = render(
      <Slider
        id="zoom"
        label="Zoom"
        defaultValue={20}
        minValue={10}
        maxValue={30}
        onChange={change}
        onChangeEnd={commit}
        getValue={(v) => `${v}%`}
        startContent="start"
        endContent="end"
      />,
    );
    const slider = screen.getByRole('slider');
    expect(slider).toHaveAttribute('aria-valuemin', '10');
    expect(slider).toHaveAttribute('aria-valuemax', '30');
    fireEvent.keyDown(slider, { key: 'ArrowRight' });
    expect(change).toHaveBeenCalledWith(21);
    expect(commit).toHaveBeenCalled();
    rerender(<Slider value={[15]} min={0} max={50} isDisabled />);
    expect(screen.getByRole('slider')).toHaveAttribute('aria-valuenow', '15');
    rerender(<Slider value={25} min={0} max={50} />);
    expect(screen.getByRole('slider')).toHaveAttribute('aria-valuenow', '25');
  });
  it('disclosure supports explicit and toggle changes and preserves supplied props', () => {
    const { result } = renderHook(() => useDisclosure());
    expect(result.current.isOpen).toBe(false);
    const props = { id: 'trigger' };
    expect(result.current.getButtonProps(props)).toBe(props);
    expect(result.current.getDisclosureProps(props)).toBe(props);
    expect(result.current.getButtonProps()).toEqual({});
    expect(result.current.getDisclosureProps()).toEqual({});
    const { unmount } = render(<DisclosureHarness />);
    fireEvent.click(screen.getByText('open'));
    expect(screen.getByText('opened')).toBeVisible();
    fireEvent.click(screen.getByText('toggle'));
    expect(screen.getByText('closed')).toBeVisible();
    fireEvent.click(screen.getByText('explicit'));
    expect(screen.getByText('opened')).toBeVisible();
    fireEvent.click(screen.getByText('close'));
    expect(screen.getByText('closed')).toBeVisible();
    unmount();
  });
});
function DisclosureHarness() {
  const d = useDisclosure();
  return (
    <>
      <span>{d.isOpen ? 'opened' : 'closed'}</span>
      <button onClick={d.onOpen}>open</button>
      <button onClick={d.onClose}>close</button>
      <button onClick={() => d.onOpenChange()}>toggle</button>
      <button onClick={() => d.onOpenChange(true)}>explicit</button>
    </>
  );
}

describe('modal events', () => {
  it.each(['sheet', 'fullscreen'] as const)(
    'passes the %s mobile presentation through the portal while retaining close behavior',
    (mobilePresentation) => {
      const close = vi.fn();
      render(
        <Modal isOpen mobilePresentation={mobilePresentation} onClose={close}>
          <ModalContent>
            <ModalHeader>Mobile dialog</ModalHeader>
            <ModalBody>Scrollable content</ModalBody>
            <ModalFooter>Actions</ModalFooter>
          </ModalContent>
        </Modal>,
      );
      const dialog = screen.getByRole('dialog');
      expect(dialog).toHaveAttribute('data-mobile-presentation', mobilePresentation);
      expect(dialog.querySelector('.pixb-modal-header')).toHaveTextContent('Mobile dialog');
      expect(dialog.querySelector('.pixb-modal-body')).toHaveTextContent('Scrollable content');
      expect(dialog.querySelector('.pixb-modal-footer')).toHaveTextContent('Actions');
      fireEvent.click(screen.getByRole('button', { name: 'close' }));
      expect(close).toHaveBeenCalledOnce();
    },
  );
  it('dismisses on escape and outside pointer interactions with supplied callbacks', async () => {
    vi.stubGlobal('PointerEvent', MouseEvent);
    const close = vi.fn(),
      outside = vi.fn(),
      interact = vi.fn(),
      escape = vi.fn();
    const { rerender } = render(
      <Modal isOpen onClose={close}>
        <ModalContent
          onEscapeKeyDown={escape}
          onPointerDownOutside={outside}
          onInteractOutside={interact}
        >
          <ModalHeader>Title</ModalHeader>
        </ModalContent>
      </Modal>,
    );
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(escape).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledOnce();
    rerender(
      <Modal isOpen onClose={close}>
        <ModalContent onPointerDownOutside={outside} onInteractOutside={interact}>
          <ModalHeader>Title</ModalHeader>
        </ModalContent>
      </Modal>,
    );
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    fireEvent.pointerDown(document.querySelector('.pixb-modal-overlay')!, { button: 1 });
    expect(outside).toHaveBeenCalled();
    expect(interact).toHaveBeenCalled();
    expect(close).toHaveBeenCalledTimes(2);
  });
  it.each(['sm', 'md', 'xl', 'full', undefined])(
    'dismisses a %s modal using its close button',
    (size) => {
      const close = vi.fn(),
        change = vi.fn();
      render(
        <Modal isOpen size={size} onClose={close} onOpenChange={change}>
          <ModalContent>
            <ModalHeader>Title</ModalHeader>
            <ModalBody>Body</ModalBody>
            <ModalFooter>Footer</ModalFooter>
          </ModalContent>
        </Modal>,
      );
      expect(screen.getByRole('dialog')).toHaveTextContent('Body');
      fireEvent.click(screen.getByRole('button', { name: 'close' }));
      expect(close).toHaveBeenCalledOnce();
      expect(change).toHaveBeenCalledWith(false);
    },
  );
  it('forwards content events while preventing parent handlers and dismisses on the overlay', () => {
    const parent = vi.fn(),
      close = vi.fn(),
      click = vi.fn(),
      dbl = vi.fn(),
      mouse = vi.fn(),
      pointer = vi.fn();
    render(
      <div onClick={parent}>
        <Modal isOpen onClose={close}>
          <ModalContent
            onClick={click}
            onDoubleClick={dbl}
            onMouseDown={mouse}
            onPointerDown={pointer}
          >
            <ModalHeader>Title</ModalHeader>
          </ModalContent>
        </Modal>
      </div>,
    );
    const dialog = screen.getByRole('dialog');
    fireEvent.click(dialog);
    fireEvent.doubleClick(dialog);
    fireEvent.mouseDown(dialog);
    fireEvent.pointerDown(dialog);
    expect(click).toHaveBeenCalledOnce();
    expect(dbl).toHaveBeenCalledOnce();
    expect(mouse).toHaveBeenCalledOnce();
    expect(pointer).toHaveBeenCalledOnce();
    expect(parent).not.toHaveBeenCalled();
    fireEvent.click(document.querySelector('.pixb-modal-overlay')!);
    expect(close).toHaveBeenCalledOnce();
  });
  it('supports a non-dismissable modal without a header close button', () => {
    const close = vi.fn(),
      escape = vi.fn();
    render(
      <Modal isOpen isDismissable={false} onClose={close}>
        <ModalContent onEscapeKeyDown={escape}>
          <ModalHeader hideCloseButton>Title</ModalHeader>
        </ModalContent>
      </Modal>,
    );
    expect(screen.queryByRole('button', { name: 'close' })).not.toBeInTheDocument();
    fireEvent.click(document.querySelector('.pixb-modal-overlay')!);
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(escape).toHaveBeenCalledOnce();
    expect(close).not.toHaveBeenCalled();
  });
  it('forwards outside interactions while retaining a non-dismissable dialog', async () => {
    vi.stubGlobal('PointerEvent', MouseEvent);
    const outside = vi.fn(),
      interact = vi.fn(),
      close = vi.fn();
    render(
      <Modal isOpen isDismissable={false} onClose={close}>
        <ModalContent onPointerDownOutside={outside} onInteractOutside={interact}>
          <ModalHeader>Title</ModalHeader>
        </ModalContent>
      </Modal>,
    );
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    fireEvent.pointerDown(document.querySelector('.pixb-modal-overlay')!, { button: 1 });
    fireEvent.click(document.querySelector('.pixb-modal-overlay')!);
    expect(outside).toHaveBeenCalled();
    expect(interact).toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
  });
});

it('automatically dismisses expired notifications and cancels pending frames on unmount', () => {
  vi.useFakeTimers();
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frames.push(callback);
    return frames.length;
  });
  const cancel = vi.fn();
  vi.stubGlobal('cancelAnimationFrame', cancel);
  const { unmount } = render(<ToastProvider placement="top-right" />);
  act(() => {
    addToast({ title: 'Saved', timeout: 100 });
  });
  act(() => {
    vi.advanceTimersByTime(100);
  });
  expect(screen.getByText('Saved').closest('.pixb-toast')).toHaveClass('pixb-toast-exiting');
  act(() => {
    vi.advanceTimersByTime(260);
  });
  expect(screen.queryByText('Saved')).not.toBeInTheDocument();
  act(() => {
    addToast({ title: 'Pending' });
  });
  unmount();
  expect(cancel).toHaveBeenCalled();
  vi.useRealTimers();
});
describe('modal focus restoration', () => {
  function Harness({
    onCloseAutoFocus,
    removeOpener = false,
    returnFocusTo,
  }: {
    onCloseAutoFocus?: (event: Event) => void;
    removeOpener?: boolean;
    returnFocusTo?: React.RefObject<HTMLElement | null>;
  }) {
    const [open, setOpen] = React.useState(false);
    const [opened, setOpened] = React.useState(false);
    return (
      <>
        {!(removeOpener && opened) && (
          <button
            onClick={() => {
              setOpen(true);
              setOpened(true);
            }}
          >
            Open
          </button>
        )}
        <button>Elsewhere</button>
        <Modal isOpen={open} onOpenChange={setOpen}>
          <ModalContent onCloseAutoFocus={onCloseAutoFocus} returnFocusTo={returnFocusTo}>
            <ModalHeader>Title</ModalHeader>
            <ModalBody>
              <input autoFocus aria-label="Name" />
            </ModalBody>
            <ModalFooter>
              <Button onPress={() => setOpen(false)}>Cancel</Button>
            </ModalFooter>
          </ModalContent>
        </Modal>
      </>
    );
  }

  async function openFrom(name = 'Open') {
    const opener = screen.getByRole('button', { name });
    opener.focus();
    fireEvent.click(opener);
    await screen.findByRole('dialog');
    return opener;
  }

  it('returns focus to the element that opened a modal without a trigger', async () => {
    render(<Harness />);
    const opener = await openFrom();
    expect(opener).not.toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(opener).toHaveFocus();

    await openFrom();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(opener).toHaveFocus();
  });

  it('keeps a caller-chosen close target and skips an opener that is gone', async () => {
    const { unmount } = render(
      <Harness
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          screen.getByRole('button', { name: 'Elsewhere' }).focus();
        }}
      />,
    );
    await openFrom();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Elsewhere' })).toHaveFocus();
    unmount();

    render(<Harness removeOpener />);
    await openFrom();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.queryByRole('button', { name: 'Open' })).not.toBeInTheDocument();
    expect(document.activeElement).toBe(document.body);
  });

  it('shows the returned focus ring only when the modal was closed from the keyboard', async () => {
    render(<Harness />);
    const opener = await openFrom();
    const focus = vi.spyOn(opener, 'focus');
    const cancel = screen.getByRole('button', { name: 'Cancel' });
    fireEvent.pointerDown(cancel);
    fireEvent.click(cancel, { detail: 1 });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(opener).toHaveFocus();
    expect(focus).toHaveBeenLastCalledWith({ preventScroll: true, focusVisible: false });

    await openFrom();
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(focus).toHaveBeenLastCalledWith({ preventScroll: true, focusVisible: true });

    // A pointer press, then the keyboard: the last way the user acted wins.
    await openFrom();
    const name = screen.getByRole('textbox', { name: 'Name' });
    fireEvent.pointerDown(name);
    fireEvent.keyDown(name, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(focus).toHaveBeenLastCalledWith({ preventScroll: true, focusVisible: true });
  });

  it('treats a backdrop press as a pointer close', async () => {
    function Dismissable() {
      const [open, setOpen] = React.useState(false);
      return (
        <>
          <button onClick={() => setOpen(true)}>Open</button>
          <Modal isOpen={open} onOpenChange={setOpen}>
            <ModalContent>
              <ModalHeader>Title</ModalHeader>
            </ModalContent>
          </Modal>
        </>
      );
    }
    render(<Dismissable />);
    const opener = await openFrom();
    const focus = vi.spyOn(opener, 'focus');
    const overlay = document.querySelector('.pixb-modal-overlay') as HTMLElement;
    fireEvent.pointerDown(overlay);
    fireEvent.click(overlay);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(focus).toHaveBeenLastCalledWith({ preventScroll: true, focusVisible: false });
  });

  it('falls back to how the modal was opened when nothing inside was used', async () => {
    function Remote() {
      const [open, setOpen] = React.useState(false);
      React.useEffect(() => {
        if (!open) return;
        const timer = setTimeout(() => setOpen(false), 0);
        return () => clearTimeout(timer);
      }, [open]);
      return (
        <>
          <button onClick={() => setOpen(true)}>Open</button>
          <Modal isOpen={open} onOpenChange={setOpen}>
            <ModalContent>
              <ModalHeader>Title</ModalHeader>
            </ModalContent>
          </Modal>
        </>
      );
    }
    render(<Remote />);
    const opener = screen.getByRole('button', { name: 'Open' });
    const focus = vi.spyOn(opener, 'focus');
    opener.focus();
    fireEvent.click(opener);
    await waitFor(() => expect(focus).toHaveBeenCalledTimes(2));
    // The opener had visible focus when it opened the modal, so the ring comes back with it.
    expect(focus).toHaveBeenLastCalledWith({ preventScroll: true, focusVisible: true });
  });

  it('returns focus to a chosen target instead of the opener', async () => {
    function WithTarget() {
      const target = React.useRef<HTMLButtonElement>(null);
      return (
        <>
          <button ref={target}>Target</button>
          <Harness returnFocusTo={target} />
        </>
      );
    }
    render(<WithTarget />);
    await openFrom();
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Target' })).toHaveFocus();
  });
});
