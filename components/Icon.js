import React from 'react';
import { MaterialIcons } from '@expo/vector-icons';

export default function Icon({ name, size = 20, color }) {
  return <MaterialIcons name={name} size={size} color={color} />;
}
