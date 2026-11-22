import { createTheme } from '@mui/material/styles';
import type {} from '@mui/material/themeCssVarsAugmentation';

/**
 * Focus refined: the Focus palette expressed as an MUI theme.
 * Colors are emitted as CSS variables (`--mui-palette-*`) and switch with
 * `prefers-color-scheme`; `src/styles.css` aliases its tokens to them.
 */
const fontFamily = [
  'Inter',
  '-apple-system',
  'BlinkMacSystemFont',
  '"Segoe UI"',
  '"Noto Sans"',
  '"Noto Sans JP"',
  '"Noto Sans SC"',
  'sans-serif',
].join(',');

export const theme = createTheme({
  cssVariables: { colorSchemeSelector: 'media' },
  colorSchemes: {
    light: {
      palette: {
        primary: { main: '#20262D', contrastText: '#FFFFFF' },
        secondary: { main: '#4760CC', contrastText: '#FFFFFF' },
        error: { main: '#AD4E3B', contrastText: '#FFFFFF' },
        success: { main: '#32715D', contrastText: '#FFFFFF' },
        info: { main: '#4760CC', contrastText: '#FFFFFF' },
        background: { default: '#F8F9FB', paper: '#FFFFFF' },
        text: { primary: '#20262D', secondary: '#65717E' },
        divider: '#E4E8ED',
      },
    },
    dark: {
      palette: {
        primary: { main: '#E9EDF2', contrastText: '#141619' },
        secondary: { main: '#A8B9FF', contrastText: '#141619' },
        error: { main: '#EDB09D', contrastText: '#141619' },
        success: { main: '#92CAB2', contrastText: '#141619' },
        info: { main: '#A8B9FF', contrastText: '#141619' },
        background: { default: '#141619', paper: '#1C1F23' },
        text: { primary: '#E9EDF2', secondary: '#A3AFBC' },
        divider: '#333A43',
      },
    },
  },
  shape: { borderRadius: 8 },
  typography: {
    fontFamily,
    fontSize: 14,
    fontWeightMedium: 500,
    body1: { fontSize: '0.875rem', lineHeight: 1.6 },
    body2: { fontSize: '0.8125rem', lineHeight: 1.6 },
    button: { textTransform: 'none', fontWeight: 500, letterSpacing: 0 },
  },
  components: {
    MuiButtonBase: { defaultProps: { disableRipple: true } },
    MuiButton: {
      defaultProps: { disableElevation: true, variant: 'contained' },
      styleOverrides: {
        root: ({ theme }) => ({
          minHeight: 40,
          borderRadius: 7,
          paddingInline: 16,
          gap: 2,
          whiteSpace: 'nowrap',
          // Neutral outlined/text buttons; error and other colors keep MUI's color handling.
          variants: [
            {
              props: { variant: 'outlined', color: 'primary' },
              style: {
                borderColor: theme.vars.palette.divider,
                backgroundColor: theme.vars.palette.background.paper,
                '&:hover': {
                  borderColor: `color-mix(in srgb, ${theme.vars.palette.text.secondary} 40%, ${theme.vars.palette.divider})`,
                  backgroundColor: theme.vars.palette.background.default,
                },
              },
            },
            {
              props: { variant: 'text', color: 'primary' },
              style: {
                '&:hover': {
                  backgroundColor: `color-mix(in srgb, ${theme.vars.palette.text.primary} 6%, transparent)`,
                },
              },
            },
          ],
        }),
        sizeSmall: { minHeight: 34, paddingInline: 12, fontSize: '0.75rem' },
        // MUI sizes icon slots at 18–20px; keep Font Awesome icons at the label size.
        startIcon: {
          marginInlineEnd: 6,
          marginInlineStart: -2,
          '&& > *:nth-of-type(1)': { fontSize: '0.95em' },
        },
        endIcon: { marginInlineStart: 6, '&& > *:nth-of-type(1)': { fontSize: '0.85em' } },
      },
    },
    MuiIconButton: {
      styleOverrides: {
        root: ({ theme }) => ({
          borderRadius: 7,
          width: 40,
          height: 40,
          fontSize: 15,
          color: theme.vars.palette.text.secondary,
          '&:hover': {
            color: theme.vars.palette.text.primary,
            backgroundColor: `color-mix(in srgb, ${theme.vars.palette.text.primary} 6%, transparent)`,
          },
        }),
        sizeSmall: { width: 32, height: 32, fontSize: 13 },
        colorError: ({ theme }) => ({ color: theme.vars.palette.error.main }),
      },
    },
    MuiOutlinedInput: {
      styleOverrides: {
        root: ({ theme }) => ({
          borderRadius: 7,
          backgroundColor: theme.vars.palette.background.paper,
          fontSize: '0.875rem',
          '& .MuiOutlinedInput-notchedOutline': { borderColor: theme.vars.palette.divider },
          '&:hover:not(.Mui-disabled, .Mui-focused) .MuiOutlinedInput-notchedOutline': {
            borderColor: `color-mix(in srgb, ${theme.vars.palette.text.secondary} 45%, ${theme.vars.palette.divider})`,
          },
          '&.Mui-focused .MuiOutlinedInput-notchedOutline': {
            borderColor: theme.vars.palette.secondary.main,
            borderWidth: 1,
            boxShadow: `0 0 0 3px color-mix(in srgb, ${theme.vars.palette.secondary.main} 18%, transparent)`,
          },
        }),
        input: { paddingBlock: 10, paddingInline: 11 },
        multiline: {
          padding: 0,
          '& textarea': {
            paddingBlock: 10,
            paddingInline: 11,
            lineHeight: 1.7,
            resize: 'vertical',
          },
        },
        sizeSmall: { fontSize: '0.75rem' },
      },
    },
    MuiNativeSelect: {
      styleOverrides: {
        select: { '&&': { paddingRight: 34 } },
        icon: ({ theme }) => ({
          color: theme.vars.palette.text.secondary,
          right: 12,
          top: 'calc(50% - 0.4em)',
          fontSize: '0.75em',
        }),
      },
    },
    MuiPaper: {
      defaultProps: { elevation: 0 },
      styleOverrides: { outlined: { borderRadius: 12 } },
    },
    MuiChip: {
      defaultProps: { size: 'small' },
      styleOverrides: {
        root: ({ theme }) => ({
          borderRadius: 5,
          height: 22,
          fontSize: '0.6875rem',
          fontWeight: 500,
          backgroundColor: `color-mix(in srgb, ${theme.vars.palette.text.secondary} 10%, transparent)`,
          color: theme.vars.palette.text.secondary,
          variants: (['secondary', 'success', 'error'] as const).map((color) => ({
            props: { color },
            style: {
              backgroundColor: `color-mix(in srgb, ${theme.vars.palette[color].main} 11%, transparent)`,
              color: theme.vars.palette[color].main,
            },
          })),
        }),
        label: { paddingInline: 7 },
        icon: { fontSize: 10, marginInlineStart: 7, marginInlineEnd: -3, color: 'inherit' },
      },
    },
    MuiAlert: {
      defaultProps: { variant: 'outlined' },
      styleOverrides: {
        root: ({ theme }) => ({
          borderRadius: 8,
          marginBlock: 12,
          fontSize: '0.8125rem',
          alignItems: 'flex-start',
          variants: (['error', 'info', 'success'] as const).map((severity) => ({
            props: { severity },
            style: {
              color: theme.vars.palette[severity].main,
              borderColor: `color-mix(in srgb, ${theme.vars.palette[severity].main} 30%, transparent)`,
              backgroundColor: `color-mix(in srgb, ${theme.vars.palette[severity].main} 6%, transparent)`,
              '& .MuiAlert-icon': { color: 'inherit' },
            },
          })),
        }),
        icon: { fontSize: 15, paddingBlock: 9, opacity: 1 },
      },
    },
    MuiLinearProgress: {
      styleOverrides: {
        root: ({ theme }) => ({
          height: 4,
          borderRadius: 3,
          backgroundColor: `color-mix(in srgb, ${theme.vars.palette.text.secondary} 12%, transparent)`,
        }),
        bar: { borderRadius: 3 },
      },
    },
    MuiCheckbox: { defaultProps: { size: 'small', color: 'secondary' } },
    MuiFormControlLabel: {
      styleOverrides: { label: { fontSize: '0.8125rem' }, root: { marginInlineStart: -8 } },
    },
    MuiListItemButton: {
      styleOverrides: {
        root: ({ theme }) => ({
          borderRadius: 7,
          gap: 10,
          paddingBlock: 8,
          paddingInline: 12,
          color: theme.vars.palette.text.secondary,
          '&:hover': {
            backgroundColor: `color-mix(in srgb, ${theme.vars.palette.text.primary} 5%, transparent)`,
          },
          '&.active': {
            backgroundColor: theme.vars.palette.background.paper,
            color: theme.vars.palette.text.primary,
            boxShadow: `0 0 0 1px ${theme.vars.palette.divider}`,
          },
        }),
      },
    },
    MuiCircularProgress: { defaultProps: { color: 'inherit', size: 18, thickness: 5 } },
  },
});
