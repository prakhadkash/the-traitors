import { Masthead, Motif } from "@/app/components/ui";

export default function NotFound() {
  return (
    <>
      <Motif />
      <Masthead />
      <main className="container">
        <div style={{ padding: "clamp(60px,10vw,120px) 0", maxWidth: "20ch" }}>
          <p className="eyebrow">Dead end</p>
          <h1 style={{ marginTop: 16 }}>
            That link doesn&apos;t open{" "}
            <em style={{ fontStyle: "italic", color: "var(--accent)" }}>anything.</em>
          </h1>
          <p className="lead">
            Player and host links are one long token each. Check you copied the whole
            thing, or ask your host to send it again.
          </p>
        </div>
      </main>
    </>
  );
}
