export interface StartStep {
  command: string;
  description: string;
  label: string;
  note?: string;
  title: string;
}

export const startSteps: StartStep[] = [
  {
    title: "Install gs",
    label: "install commands",
    description:
      "Downloads the latest checksum-verified binary for Linux, macOS, or Windows POSIX shells (Git Bash / MSYS2) and installs it to ~/.local/bin (falls back to building from source if Go is installed).",
    command: "curl -fsSL https://gitslice.io/install.sh | sh\ngs version",
    note: 'If your shell says command not found, add ~/.local/bin to PATH: export PATH="$HOME/.local/bin:$PATH".'
  },
  {
    title: "Sign in",
    label: "sign-in commands",
    description:
      "Authenticate once in your browser; the CLI and web app share the same identity. Coding agents can onboard without a browser via gs onboard or a single-use invite token.",
    command: "gs auth login\ngs auth status"
  },
  {
    title: "Initialize your home slice",
    label: "workspace initialization commands",
    description:
      "Every account has a private home slice rooted at //<you>. Pass a new or empty directory to gs init. Single-path slices check out flat at the workspace root by default (pass --preserve-root for the legacy <you>/ layout).",
    command: "gs init <you>/home ~/work/home\ncd ~/work/home\n# example: gs init nic/home ~/work/home",
    note: "Working on a large slice? Pass --lazy to mount it on demand (works out of the box on macOS via local NFSv3, and on Linux with FUSE 3)."
  },
  {
    title: "Edit files and inspect changes",
    label: "edit and inspect commands",
    description:
      "Create or edit files in your workspace with any editor, then check what the workspace will include.",
    command: 'echo "hello gitslice" > HELLO.md\ngs status\ngs diff'
  },
  {
    title: "Push and land a changeset",
    label: "changeset push and land commands",
    description:
      "Changesets are the review and landing unit. Pushing creates v1 (or uploads v2, v3, ... on subsequent edits), and landing validates required checks and approvals before publishing an immutable native commit on refs/accounts/<you>/main.",
    command:
      'gs push -m "add greeting"\ngs land --wait\ngs status\n\n# shorthand: push and enqueue landing in one step\ngs push -m "add greeting" --land --wait',
    note: "Run gs sync to pull newer changes from main, gs search <query> for commit-exact code search, gs browse --print HELLO.md for a verified web URL, or gs doctor if anything looks off."
  }
];
