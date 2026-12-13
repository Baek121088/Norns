# Contributing to Norns

Thank you for your interest in contributing to **Norns**!

## Development Setup

1. Fork and clone [Baek121088/Norns](https://github.com/Baek121088/Norns).
2. Install frontend dependencies:
   ```bash
   npm install
   ```
3. Run the desktop app in development mode:
   ```bash
   npm run tauri dev
   ```

## Before Opening a Pull Request

- Ensure TypeScript compiles cleanly with zero errors:
  ```bash
  npm run build
  ```
- Ensure Rust unit tests pass:
  ```bash
  cd src-tauri && cargo test
  ```
- Keep UI changes consistent with both **Light** and **Dark** comic themes and add translation keys for `ko`, `ja`, `en`, and `zh` in `src/lib/i18n.ts`.
