import { StrictMode, useEffect, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import './gallery.css';
import { Overview, type ThemeChoice } from './Overview';
import { PanelFrame, type PanelTab } from './PanelFrame';
import { AuditScreen, AuditToolbar } from './screens/AuditScreen';
import { ContentScreen } from './screens/ContentScreen';
import { GeogridScreen, GeogridToolbar } from './screens/GeogridScreen';
import { OptionsScreen } from './screens/OptionsScreen';
import { ReportScreen } from './screens/ReportScreen';
import { ReviewsScreen, ReviewsToolbar } from './screens/ReviewsScreen';

/**
 * One page, routed by the query string:
 *   (nothing)              the overview: tokens, components, screens in iframes
 *   ?screen=audit|geogrid|reviews   a side panel screen, alone, at the window's width
 *   ?screen=options        the options page
 *   ?screen=options-confirm  the options page with the confirmation dialog open
 *   ?screen=report         the print base
 *   ?screen=content        the blocks injected in the host page
 *   &theme=light|dark      forces a theme (default: follows the system)
 */
const params = new URLSearchParams(window.location.search);
const screen = params.get('screen');
const forced = params.get('theme');
const initialTheme: ThemeChoice = forced === 'light' || forced === 'dark' ? forced : 'auto';

function panel(initial: PanelTab): ReactNode {
  return (
    <PanelFrame
      initial={initial}
      screens={{
        audit: <AuditScreen />,
        geogrid: <GeogridScreen />,
        reviews: <ReviewsScreen />,
      }}
      toolbars={{
        audit: <AuditToolbar />,
        geogrid: <GeogridToolbar />,
        reviews: <ReviewsToolbar />,
      }}
    />
  );
}

function Gallery() {
  const [theme, setTheme] = useState<ThemeChoice>(initialTheme);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  switch (screen) {
    case 'audit':
    case 'geogrid':
    case 'reviews':
      return panel(screen);
    case 'options':
      return <OptionsScreen />;
    case 'options-confirm':
      return <OptionsScreen confirmOpen />;
    case 'report':
      return <ReportScreen />;
    case 'content':
      return <ContentScreen />;
    default:
      return <Overview theme={theme} onTheme={setTheme} />;
  }
}

document.documentElement.dataset.theme = initialTheme;

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root');

createRoot(root).render(
  <StrictMode>
    <Gallery />
  </StrictMode>,
);
