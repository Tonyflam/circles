/**
 * Type shim for @worldcoin/mini-apps-ui-kit-react.
 * The published package points "types" at dist/index.d.ts, which is not
 * shipped — so we declare the components used in this app.
 */
declare module '@worldcoin/mini-apps-ui-kit-react' {
  import type { ComponentType, ReactNode } from 'react';

  interface BaseProps {
    children?: ReactNode;
    className?: string;
  }

  export const Button: ComponentType<
    BaseProps & {
      onClick?: () => void | Promise<void>;
      disabled?: boolean;
      size?: 'sm' | 'md' | 'lg';
      variant?: 'primary' | 'secondary' | 'tertiary';
      type?: 'button' | 'submit';
    }
  >;

  export const LiveFeedback: ComponentType<
    BaseProps & {
      label?: { failed?: string; pending?: string; success?: string };
      state?: 'pending' | 'success' | 'failed' | undefined;
    }
  >;

  export const Marble: ComponentType<{ src?: string; className?: string }>;

  export const TopBar: ComponentType<
    BaseProps & { title?: string; endAdornment?: ReactNode }
  >;

  export const Tabs: ComponentType<
    BaseProps & { value?: string; onValueChange?: (value: string) => void }
  >;

  export const TabItem: ComponentType<
    BaseProps & { value: string; icon?: ReactNode; label?: string }
  >;

  export const CircularIcon: ComponentType<
    BaseProps & { size?: 'sm' | 'md' | 'lg' }
  >;

  export const ListItem: ComponentType<
    BaseProps & {
      description?: ReactNode;
      label?: ReactNode;
      startAdornment?: ReactNode;
      endAdornment?: ReactNode;
    }
  >;
}
