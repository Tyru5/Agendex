import { memo } from 'react';
import Markdown from 'react-markdown';
import { planMarkdownComponents, planMarkdownRemarkPlugins } from './markdownRenderConfig.ts';

export const PlanUploadPreview = memo(function PlanUploadPreview({ content }: { content: string }) {
  return (
    <article className="plan-markdown">
      <Markdown remarkPlugins={planMarkdownRemarkPlugins} components={planMarkdownComponents}>
        {content}
      </Markdown>
    </article>
  );
});
