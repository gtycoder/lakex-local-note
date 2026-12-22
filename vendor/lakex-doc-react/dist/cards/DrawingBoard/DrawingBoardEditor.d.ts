import React from 'react';
import type { ICardProps } from '../types';
import type { IDrawingBoardCardValue } from './types';
declare class DrawingBoardEditor extends React.Component<ICardProps<IDrawingBoardCardValue>> {
    private handleChange;
    render(): React.JSX.Element;
}
export default DrawingBoardEditor;
