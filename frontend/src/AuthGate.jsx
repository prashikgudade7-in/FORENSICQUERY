import App from './App.jsx'

// Public hackathon-review entry point.
// Authentication is intentionally bypassed so reviewers can open the workspace.
export default function AuthGate() {
  return <App />
}
