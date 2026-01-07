import defaultMdxComponents from 'fumadocs-ui/mdx';
import type { MDXComponents } from 'mdx/types';
import { cn } from '@/lib/cn';
import { CodeGroup, CodeGroupItem } from '@/components/code-group';
import { Steps } from '@/components/steps';


function MarkdownImage({
  maxWidth,
  width,
  alt = '',
  className,
  style,
  ...props
}: React.ComponentProps<'img'> & { maxWidth?: string | number }) {
  const resolvedMaxWidth =
    typeof maxWidth === 'number' ? `${maxWidth}px` : maxWidth;
  // Backwards-compatible alias: many docs use `<img width={360} />`.
  // We keep images responsive (`width: 100%`) and interpret `width` as a max width.
  const resolvedWidthAsMax =
    typeof width === 'number' ? `${width}px` : typeof width === 'string' ? width : undefined;

  return (
    <img
      {...props}
      alt={alt}
      width={width}
      className={cn('rounded-lg', className)}
      style={{
        width: '100%',
        height: 'auto',
        maxWidth: resolvedMaxWidth ?? resolvedWidthAsMax ?? style?.maxWidth ?? '100%',
        ...style,
      }}
    />
  );
}

export function getMDXComponents(components?: MDXComponents): MDXComponents {
  return {
    ...defaultMdxComponents,
    img: MarkdownImage,
    CodeGroup,
    CodeGroupItem,
    Steps,
    ...components,
  };
}
