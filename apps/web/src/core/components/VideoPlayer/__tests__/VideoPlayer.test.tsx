// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { VideoPlayer } from '../VideoPlayer';
const frameCallbacks=vi.hoisted(()=>({fail:()=>{}}));
vi.mock('../EmbedVideoFrame',async()=>{
 const actual=await vi.importActual<typeof import('../EmbedVideoFrame')>('../EmbedVideoFrame');
 return {EmbedVideoFrame:(props:Parameters<typeof actual.EmbedVideoFrame>[0])=>{
  frameCallbacks.fail=props.onError;
  return <actual.EmbedVideoFrame {...props}/>;
 }};
});

vi.mock('@/core/hooks/useMediaPlaybackPolicy', () => ({
  useMediaPlaybackPolicy: () => ({
    allowIframeAutoplay: false,
    nativeVideoPreload: 'none',
    pauseWhenHidden: true,
    pauseWhenOutsideViewport: true,
    shouldUseEmbedFacade: true,
  }),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => {
      if (key === 'media.tapToPlay') return 'Tap to play';
      if (key === 'media.videoPreview') return 'Video preview';
      return key;
    },
  }),
}));

describe('VideoPlayer embed facade', () => {
  it('does not mount a YouTube iframe until the user taps the facade', () => {
    render(
      <div className="h-64">
        <VideoPlayer
          playbackContext="lesson"
          title="Lesson video"
          videoProvider="youtube"
          videoProviderId="BPdRvEnrZA8"
        />
      </div>
    );

    expect(screen.queryByTitle('Lesson video')).not.toBeInTheDocument();

    fireEvent.click(screen.getByText('Tap to play'));

    const iframe = screen.getByTitle('Lesson video');
    expect(iframe).toBeInTheDocument();
    expect(iframe).toHaveAttribute('loading', 'lazy');
    expect(iframe.getAttribute('allow') ?? '').not.toContain('autoplay');
  });
});

afterEach(cleanup);

it('no hereda la activación al cambiar de YouTube a Vimeo con el mismo ID',()=>{
 const props={title:'Video sintético',videoProviderId:'12345678901'};
 const view=render(<VideoPlayer {...props} videoProvider="youtube"/>);
 fireEvent.click(screen.getByText('Tap to play'));expect(screen.getByTitle(props.title)).toBeInTheDocument();
 view.rerender(<VideoPlayer {...props} videoProvider="vimeo"/>);
 expect(screen.queryByTitle(props.title)).not.toBeInTheDocument();expect(screen.getByText('Tap to play')).toBeInTheDocument();
});

it.each([['youtube','BPdRvEnrZA8','www.youtube.com'],['vimeo','123456789','player.vimeo.com']] as const)('activa %s explícitamente con el iframe del proveedor previsto', (provider,id,host)=>{
 render(<VideoPlayer title="Video sintético" videoProvider={provider} videoProviderId={id}/>);
 expect(screen.queryByTitle('Video sintético')).not.toBeInTheDocument();
 fireEvent.click(screen.getByText('Tap to play'));
 const iframe=screen.getByTitle('Video sintético');const url=new URL(iframe.getAttribute('src')!);
 expect(url.hostname).toBe(host);expect(url.pathname).toContain(id);expect(iframe.getAttribute('allow')).not.toContain('autoplay');
});
it('retira el error anterior al cambiar de proveedor aunque el ID sea igual',()=>{
 const props={title:'Video sintético',videoProviderId:'12345678901'};const view=render(<VideoPlayer {...props} videoProvider="youtube"/>);
 fireEvent.click(screen.getByText('Tap to play'));act(()=>frameCallbacks.fail());
 expect(screen.getByText('Error al cargar el video')).toBeInTheDocument();
 view.rerender(<VideoPlayer {...props} videoProvider="vimeo"/>);
 expect(screen.queryByText('Error al cargar el video')).not.toBeInTheDocument();expect(screen.getByText('Tap to play')).toBeInTheDocument();
});
