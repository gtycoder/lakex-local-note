import React from 'react';
import type { ICardProps } from '../types';
import type { ITextToDiagramCardValue } from './types';
declare class TextToDiagramEditor extends React.Component<ICardProps<ITextToDiagramCardValue>> {
    private handleChange;
    private handleResize;
    render(): React.JSX.Element;
}
export default TextToDiagramEditor;
