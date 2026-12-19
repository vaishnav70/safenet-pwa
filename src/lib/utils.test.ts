import {describe,it,expect} from 'vitest';
import {validIndianPhone,haversineM,alertMessage,normalizePhone} from './utils';
describe('utils',()=>{
 it('validates Indian phones',()=>{expect(validIndianPhone('9876543210')).toBe(true);expect(validIndianPhone('+91 98765 43210')).toBe(true);expect(validIndianPhone('12345')).toBe(false)});
 it('normalizes',()=>{expect(normalizePhone('9876543210')).toBe('919876543210')});
 it('distance Delhi-Jaipur ~235km',()=>{const d=haversineM({lat:28.61,lng:77.20},{lat:26.91,lng:75.78});expect(d).toBeGreaterThan(200000);expect(d).toBeLessThan(270000)});
 it('alert contains maps link',()=>{expect(alertMessage('Asha',3,{lat:1,lng:2})).toContain('google.com/maps')});
});
