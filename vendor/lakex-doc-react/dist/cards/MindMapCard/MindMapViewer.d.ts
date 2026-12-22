import React from 'react';
import type { ICardProps } from '../types';
import type { IMindMapCardValue } from './types';
import '@xiangfa/mindmap/style.css';
declare class MindMapViewerComponent extends React.Component<ICardProps<IMindMapCardValue>> {
    render(): React.JSX.Element;
}
export default MindMapViewerComponent;
