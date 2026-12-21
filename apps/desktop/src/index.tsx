import { createRoot } from 'react-dom/client';
import { useState } from 'react';

function App() {
  const [source, setSource] = useState('');
  return <main>
    <button data-open onClick={async () => {
      const file = await window.cinebox.open();
      if (file) setSource(file.url);
    }}>Open video</button>
    {source && <video controls autoPlay src={source} />}
  </main>;
}

createRoot(document.getElementById('root')!).render(<App />);
