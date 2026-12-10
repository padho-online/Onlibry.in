import React from 'react';
import {createRoot} from 'react-dom/client';
import {MemoryRouter,Routes,Route} from 'react-router-dom';
import '../../../src/index.css';
import AdminDashboard from '../../../src/pages/admin/AdminDashboard.jsx';
import metadata from './fixture-pages.json';
const screens=import.meta.glob('../../../src/pages/admin/*.jsx');
const blog=import.meta.glob('../../../src/blogger/pages/*.jsx');
const key=new URLSearchParams(location.search).get('page')||'upload';
const [file,route]=metadata[key];
const module=(screens['../../../src/pages/admin/'+file+'.jsx']||blog['../../../src/blogger/pages/'+file+'.jsx']);
const {default:Screen}=await module();
class FixtureBoundary extends React.Component{
  constructor(props){super(props);this.state={error:null};}
  static getDerivedStateFromError(error){return {error};}
  render(){return this.state.error?<p role="alert" id="fixture-error">{this.state.error.message}</p>:this.props.children;}
}
createRoot(document.querySelector('#root')).render(<MemoryRouter initialEntries={[route]}><Routes>
  <Route element={<AdminDashboard/>}><Route path={route} element={<FixtureBoundary><Screen/></FixtureBoundary>}/></Route>
</Routes></MemoryRouter>);
