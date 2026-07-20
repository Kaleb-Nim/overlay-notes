import { createRoot } from 'react-dom/client';
import { PdfViewerApp } from '@/components/PdfViewerApp';

const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('[pdf-viewer] #root not found');

createRoot(rootElement).render(<PdfViewerApp />);
