insert into public.catalog_publications (name)
values ('Victory Books')
on conflict (name) do nothing;

update public.catalog_books
set series = 'Victory Books'
where series = 'Victory Series';

delete from public.catalog_publications
where name = 'Victory Series';
