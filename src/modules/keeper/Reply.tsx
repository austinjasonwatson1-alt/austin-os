import { replyBlocks } from './logic';

/** A reply with its light formatting (bold labels, lists, small headings), built from text only, never HTML. */
export function Reply({ text }: { text: string }) {
  return (
    <div className="reply">
      {replyBlocks(text).map((b, i) => {
        const parts = b.parts.map((p, j) => (p.bold ? <strong key={j}>{p.text}</strong> : <span key={j}>{p.text}</span>));
        if (b.kind === 'h') return <h4 key={i}>{parts}</h4>;
        if (b.kind === 'li') return <p key={i} className="li">{parts}</p>;
        if (b.kind === 'ol') return <p key={i} className="li ol">{parts}</p>;
        return <p key={i}>{parts}</p>;
      })}
    </div>
  );
}

